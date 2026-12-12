#!/usr/bin/env python3
"""Project stored content from fresh grandMA3 XML. Use read-live.py for live retrieval."""
import argparse
import collections
import json
import pathlib
import sys
import xml.etree.ElementTree as ET

def local_tag(element):
    return element.tag.rsplit('}', 1)[-1]


def xml_summary(paths, wanted_id, wanted_type):
    files = set()
    for raw in paths:
        path = pathlib.Path(raw).expanduser().resolve()
        if path.is_dir():
            files.update(path.glob('*.xml'))
        elif path.is_file():
            files.add(path)
        else:
            raise ValueError(f'Input does not exist: {path}')
    if not files:
        raise ValueError('No XML files found. Supply the actual fresh export file or its directory.')
    result = {
        'scope': 'Projects Phaser records and raw MacroLine attributes in each object, excluding DependencyExport subtrees (referenced objects are not direct stored content). Other node kinds are not interpreted. Empty stored_data does not prove an object is empty. This is not tracking, current output, or inferred applicability.',
        'pool_number_note': 'An export may omit its pool slot or default name. Use its Guid to join the live read-live.py export inventory. Cue No is NOT Sequence No; filenames are not pool slots.',
        'filter': {'ID': wanted_id, 'IDType': wanted_type},
        'summary': None,
        'files': [],
    }
    for path in sorted(files):
        root = ET.parse(path).getroot()
        if local_tag(root) != 'GMA3':
            raise ValueError(f'Not a GMA3 XML export: {path}')
        entry = {'file': str(path), 'data_version': root.get('DataVersion'), 'objects': []}
        for obj in root:
            kind = local_tag(obj)
            groups = collections.defaultdict(list)
            macro_lines = []
            def walk(node, context):
                tag = local_tag(node)
                if tag == 'DependencyExport':
                    return
                if tag in ('Cue', 'Part'):
                    context = context + ((tag, node.get('No'), node.get('Name')),)
                if tag == 'Phaser':
                    if wanted_id is not None and node.get('ID') != wanted_id:
                        return
                    if wanted_type is not None and node.get('IDType') != wanted_type:
                        return
                    identity = (context, node.get('IDType'), node.get('ID'), node.get('Selective'))
                    groups[identity].append(node.get('Attribute'))
                elif tag == 'MacroLine':
                    macro_lines.append(dict(node.attrib))
                for child in node:
                    walk(child, context)
            walk(obj, ())
            data = []
            for (context, id_type, fid, mode), attributes in groups.items():
                data.append({'context': [{'kind': tag, 'No': no, 'Name': name} for tag, no, name in context],
                             'IDType': id_type, 'ID': fid, 'stored_mode': mode,
                             'phaser_records': len(attributes), 'attributes': sorted(set(a for a in attributes if a is not None))})
            item = {'kind': kind, 'name': obj.get('Name'), 'guid': obj.get('Guid'), 'exported_object_no': obj.get('No'), 'stored_data': data}
            if wanted_id is None or data:
                item['properties'] = dict(obj.attrib)
                item['child_tags'] = sorted(set(local_tag(child) for child in obj))
            if macro_lines:
                item['macro_lines_raw'] = macro_lines
                item['command_note'] = 'Raw Command may contain hashed references. Use native child List to resolve destinations; notes/names are not effects.'
            entry['objects'].append(item)
        result['files'].append(entry)
    objects = [obj for entry in result['files'] for obj in entry['objects']]
    matches = [obj for obj in objects if obj['stored_data']]
    result['summary'] = {
        'files_read': len(result['files']),
        'object_counts_by_kind': dict(collections.Counter(obj['kind'] for obj in objects)),
        'objects_with_matching_phasers': [
            {'kind': obj['kind'], 'name': obj['name'], 'guid': obj['guid'], 'exported_object_no': obj['exported_object_no'],
             'phaser_records': sum(group['phaser_records'] for group in obj['stored_data'])}
            for obj in matches
        ],
        'matching_phaser_records_total': sum(group['phaser_records'] for obj in matches for group in obj['stored_data']),
    }
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='action', required=True)
    xml = sub.add_parser('xml', help='Project exported objects and direct stored phaser identities/attributes.')
    xml.add_argument('paths', nargs='+')
    xml.add_argument('--id', help='Exact serialized ID; do not confuse it with an internal index.')
    xml.add_argument('--id-type', help='Exact IDType; ordinary Fixture IDs use 0 in verified 2.5 exports.')
    args = parser.parse_args()
    try:
        result = xml_summary(args.paths, args.id, args.id_type)
    except (OSError, ValueError, ET.ParseError) as exc:
        parser.error(str(exc))
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == '__main__':
    sys.exit(main())
