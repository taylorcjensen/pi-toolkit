#!/usr/bin/env python3
"""Focused offline checks for selector safety, framed reads, and XML identity/content."""
import argparse
import importlib.util
import pathlib
import tempfile
import unittest
from unittest import mock

HERE = pathlib.Path(__file__).resolve().parent

def load(name, file):
    spec = importlib.util.spec_from_file_location(name, HERE / file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

live = load('ma_read_live', 'read-live.py')
xml = load('ma_inspect_data', 'inspect-data.py')


def framed(values):
    prefix = 'MAREAD_test'
    payload = ':'.join('~' if value is None else value.encode('utf-8').hex() for value in values)
    lines = [prefix + ' POOL 31:44656661756c74', prefix + ' ROW 1 ' + str(len(payload))]
    # Deliberately split hex bytes across arbitrary chunk boundaries.
    for offset in range(0, len(payload), 7):
        lines.append(prefix + ' CHUNK 1 ' + str(offset + 1) + ' ' + payload[offset:offset + 7])
    lines += [prefix + ' ENDROW 1', prefix + ' END objects=1 rows=1']
    return prefix, '\n'.join(lines)


class ReadHelpers(unittest.TestCase):
    def test_selector_accepts_numeric_forms_and_normalizes_spaces(self):
        self.assertEqual(live.selector('Macro  3.2'), 'Macro 3.2')
        live.selector('Sequence 2 Thru 8 + 10')
        live.selector('Fixture Thru')

    def test_selector_rejects_command_text(self):
        for value in ['Macro 3; Go', 'Sequence Thru No Name', 'Fixture 1 At Full',
                      'Macro 1\nGo', 'Preset 1.2 /Overwrite', 'Macro "name"', 'Macro + +']:
            with self.subTest(value=value), self.assertRaises(argparse.ArgumentTypeError):
                live.selector(value)

    def test_lua_strings_reject_nested_syntax_and_controls(self):
        for value in ["a'b", 'a"b', 'a\\b', 'a\nb', 'a\rb', 'a\tb', 'a\x00b']:
            with self.subTest(value=value), self.assertRaises(ValueError):
                live.lua_literal(value)

    def test_framing_preserves_unicode_controls_quotes_and_nil(self):
        value = 'quoted "text" / slash \\ percent %\n\t\x00灯á' * 8
        prefix, text = framed([value, 'display', None, ''])
        row = live.parse_properties(text, prefix, ['Name', 'Enabled'])['rows'][0]
        self.assertEqual(row['Name'], {'raw': value, 'display': 'display'})
        self.assertEqual(row['Enabled'], {'raw': None, 'display': ''})

    def test_missing_chunk_is_not_an_empty_value(self):
        prefix, text = framed(['long value', 'display'])
        lines = text.splitlines()
        del lines[2]
        with self.assertRaises(ValueError):
            live.parse_properties('\n'.join(lines), prefix, ['Name'])

    def test_missing_completion_is_not_an_empty_object(self):
        prefix, text = framed(['name', 'display'])
        with self.assertRaises(ValueError):
            live.parse_properties(text.rsplit('\n', 1)[0], prefix, ['Name'])

    def test_console_error_is_failure(self):
        with self.assertRaisesRegex(RuntimeError, 'read failed'):
            live.parse_properties('MAREAD_x ERROR ' + b'read failed'.hex(), 'MAREAD_x', ['Name'])

    def test_native_rows_are_preserved_not_guessed_from_column_widths(self):
        header = 'LOCK NO NAME        NOTE       COMMAND                  WAIT   ENABLED'
        row = '     1  MacroLine 1 label     Goto Sequence 2 Cue 3 Follow Yes'
        text = header + '\n' + row + '\nMAREAD_x DONE'
        self.assertEqual(live.parse_children(text, 1), header + '\n' + row)
        with self.assertRaises(ValueError):
            live.parse_children(text, 2)

    def test_absent_or_ambiguous_local_station_is_rejected(self):
        examples = ['', '1 /Applications/grandMA3 onPC 9.0.app/Contents/MacOS/grandMA3onPC\n2 /Applications/grandMA3 onPC 9.0.app/Contents/MacOS/grandMA3onPC\n']
        for output in examples:
            with mock.patch.object(live.subprocess, 'check_output', return_value=output), self.assertRaises(ValueError):
                live.station()

    def test_export_guid_reconciles_unnamed_object_without_filename_guess(self):
        inventory = {'selected_object_count': 1, 'rows': [{'No': {'raw': '734'}, 'Name': {'raw': 'Sequence 734'}, 'Guid': {'raw': None, 'display': 'AB CD'}}]}
        with tempfile.TemporaryDirectory() as directory:
            path = pathlib.Path(directory) / 'arbitrary.xml'
            path.write_text('<GMA3><Sequence Guid="ab cd"/></GMA3>')
            result = live.export_files(path.parent, inventory)
            self.assertEqual(result['exported_objects'][0]['No'], '734')
            self.assertEqual(result['exported_objects'][0]['Name'], 'Sequence 734')

    def test_export_rejects_unidentified_or_extra_top_level_objects(self):
        inventory = {'selected_object_count': 1, 'rows': [{'No': {'raw': '734'}, 'Name': {'raw': 'Sequence 734'}, 'Guid': {'raw': None, 'display': 'AB CD'}}]}
        for content in ['<GMA3><Sequence/></GMA3>',
                        '<GMA3><Sequence Guid="AB CD"/><Sequence/></GMA3>',
                        '<GMA3/>']:
            with self.subTest(content=content), tempfile.TemporaryDirectory() as directory:
                path = pathlib.Path(directory) / 'data.xml'
                path.write_text(content)
                with self.assertRaises(ValueError):
                    live.export_files(path.parent, inventory)

    def test_xml_dependency_data_is_not_direct_cue_data(self):
        content = '''<GMA3><Sequence Name="Example" Guid="AB CD"><Cue No="4"><Part>
        <PresetData><Phaser ID="42" IDType="0" Selective="Selective" Attribute="Dimmer"/></PresetData>
        <DependencyExport><Dependency><Preset><PresetData>
        <Phaser ID="42" IDType="0" Selective="Selective" Attribute="Pan"/>
        </PresetData></Preset></Dependency></DependencyExport>
        </Part></Cue></Sequence></GMA3>'''
        with tempfile.TemporaryDirectory() as directory:
            path = pathlib.Path(directory) / 'data.xml'
            path.write_text(content)
            result = xml.xml_summary([str(path)], '42', '0')
            self.assertEqual(result['summary']['matching_phaser_records_total'], 1)
            item = result['files'][0]['objects'][0]
            self.assertEqual(item['guid'], 'AB CD')
            self.assertEqual(item['stored_data'][0]['attributes'], ['Dimmer'])


if __name__ == '__main__':
    unittest.main()
