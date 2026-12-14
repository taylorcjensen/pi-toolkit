"""Routing invariants that protect future command-format exceptions. No device I/O."""
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from command_formats import CommandFormats, VARIANTS, Variant, Wire
from readback import InvalidReadback


class FormatSelection(unittest.TestCase):
    def test_numeric_range_specificity_and_unknown_fallback(self):
        key = ('rest', 'GET', 'reading')
        rules = {key: (Variant(Wire('family'), family='M9000'),
                       Variant(Wire('range'), family='M9000', since=(20,10), before=(21,0)),
                       Variant(Wire('sku'), model='M9000-X', since=(20,11)))}
        cases = [('M9000-Y','20.9.12','family'), ('M9000-Y','V20.10.0.0','range'),
                 ('M9000-Y','21','family'), ('M9000-Y','future','family'),
                 ('m9000-x','20.11','sku'), ('m9000-x','40.1','sku'), ('other','40.1','reading')]
        with patch.dict(VARIANTS, rules):
            for model, fw, expected in cases:
                with self.subTest(model=model, firmware=fw):
                    send = Mock(return_value={'measurement':1})
                    CommandFormats(model,fw).bind('rest',send)('reading')
                    send.assert_called_once_with(expected)
            send = Mock(return_value={})
            CommandFormats('M9000-X','20.11').bind('av',send)('reading')
            send.assert_called_once_with('reading')  # Same path on a different authenticated service.

    def test_ambiguous_rule_or_method_change_stops_before_send(self):
        for rules in ((Variant(Wire('one'), model='demo', since=(2,)), Variant(Wire('two'), model='demo', before=(5,))),
                      (Variant(Wire(encode=lambda q,b:(q,None))),),
                      (Variant(Wire(decode=lambda _: {'resp':{'respCode':0}})),)):
            send, attempted = Mock(), Mock()
            with patch.dict(VARIANTS, {('rest','POST','name'):rules}), self.assertRaises(InvalidReadback):
                CommandFormats('demo','3').bind('rest',send)('name',data={'name':'x'},on_send=attempted)
            send.assert_not_called(); attempted.assert_not_called()

    def test_decoder_cannot_hide_failed_device_status(self):
        decoder = Mock(return_value={'ok':True})
        with patch.dict(VARIANTS,{('av','GET','list'):(Variant(Wire(decode=decoder)),)}), self.assertRaisesRegex(InvalidReadback,'API result'):
            CommandFormats().bind('av',lambda path: {'resp':{'respCode':1}})('list')
        decoder.assert_not_called()
