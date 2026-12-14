"""Offline CLI behavior. Synthetic device responses; no switch, SSH or credential access."""
import argparse
from contextlib import contextmanager, redirect_stderr, redirect_stdout
from copy import deepcopy
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from command_formats import VARIANTS, Variant, Wire
import netgear_av as cli
import switch_read
import switch_ssh as ssh
from readback import InvalidReadback
from switch_ops import Switch, vlan_catalog
from switch_read import HTTPFailure


class Fixture:
    def __init__(self):
        self.model = 'M4250-26G4XF-PoE+'
        self.firmware = '13.0.6.8'
        self.name = {'name':'demo','location':'shop'}
        self.ports = {n:{'ID':n,'description':f'p{n}','adminMode':True,'portType':1,'portVlanId':1,
                          'isPoE':True,'txRate':0,'rtlimitUcast':{},'rtlimitMcast':{},'rtlimitBcast':{},'defVlanPrio':0} for n in (4,8,9)}
        self.power = {n:{'portid':n,'enable':True,'classification':1,'powerLimitMode':2,'powerLimit':1000,'reset':False,'status':2,'currentPower':0} for n in self.ports}
        self.vlans = {v:{'vlanId':v,'name':name,'voiceVlanState':True,'igmpConfig':{'igmpState':True}} for v,name in ((1,'Admin'),(7,'NDI'))}
        self.profile = {n:1 for n in self.ports}
        self.peer = ''; self.lag = []; self.posts = []; self.fault = None
        self.startup = self.config()

    def config(self):
        return ['! synthetic','vlan database','vlan '+','.join(str(v) for v in self.vlans),'vlan name 7 NDI','exit',
                'set prompt '+self.name['name'], *['label '+p['description'] for p in self.ports.values()]]

    def request(self,path,query=None,data=None,*,av=False):
        q = query or {}; n = q.get('portid'); vid=q.get('vlanid')
        if data is None:
            if path=='device_info': obj={'deviceInfo':{'model':self.model,'swVer':self.firmware,'serialNumber':'hardware1','numOfPorts':3}}
            elif path=='device_name': obj={'deviceName':self.name}
            elif path=='device_config':
                kind=q['file'].split('-')[0]; obj={'Device-Config':{kind.title()+'-Config':self.config() if kind=='running' else self.startup}}
            elif path=='sw_portstats': obj={'switchStatsPort':[{'portId':i,'myDesc':p['description'],'vlans':[p['portVlanId']],
                    'status':0,'speed':7,'poeStatus':2,'neighborInfo':{'name':'peer' if self.peer else '', 'capabilities':self.peer}} for i,p in self.ports.items()]}
            elif path=='swcfg_port': obj={'switchPortConfig':self.ports[n]}
            elif path=='swcfg_poe': obj={'poePortConfig':self.power[n]}
            elif path=='swcfg_vlan': obj={'switchConfigVlan':self.vlans[vid]}
            elif path=='swcfg_vlan_membership': obj={'vlanMembership':{'vlanid':vid,'portMembers':[{'port':n,'tagged':False} for n,p in self.ports.items() if p['portVlanId']==vid],'lagMembers':[]}}
            elif path=='profile/list_ex' and av: obj={'profileList':[{'vlanId':v,'name':row['name'],'profileType':'AV demo','tagged':[],
                    'untagged':[n for n,k in self.profile.items() if k==v]} for v,row in self.vlans.items()]}
            elif path=='sw_lag_cfg_ex' and av: obj={'switchConfigLagGroup':[{'groupId':1,'members':self.lag}]}
            else: raise AssertionError(('unexpected GET',path,q,av))
            return deepcopy(obj)
        self.posts.append((path,deepcopy(data)))
        if path=='profile/port' and av:
            for n in data['portToProfile']['Untaged']:
                vid=data['portToProfile']['vlanId']; self.profile[n]=vid
                if self.fault!='missed-switch': self.ports[n]['portVlanId']=vid
            if self.fault=='timeout': raise TimeoutError()
        elif path=='device_name': self.name=data['deviceName']
        elif path=='swcfg_port': self.ports[n].update(data['switchPortConfig'])
        elif path=='swcfg_poe': self.power[n].update(data['poePortConfig']); self.power[n]['reset']=False
        elif path=='swcfg_vlan': self.vlans[vid]=data['switchConfigVlan']
        elif path=='config_copy' and q=={'directive':'rtos'}: self.startup=self.config()
        elif path!='device_reboot': raise AssertionError(('unexpected write',path))
        return {'resp':{'respCode':0,'status':'success'}}

    @contextmanager
    def session(self,ip,opts,password,*,av=False):
        assert ip=='192.0.2.10'
        yield lambda p,**kw:self.request(p,av=av,**kw)


class Commands(unittest.TestCase):
    def setUp(self):
        self.fx=Fixture(); temp=self.enter(tempfile.TemporaryDirectory()); self.home=Path(temp)
        self.enter(patch.dict(os.environ,{'HOME':temp,'SWITCH_PASSWORD':'fixture-only','NETGEAR_AV_CERT_SHA256':'aa'*32},clear=True))
        self.enter(patch('netgear_av.session',self.fx.session)); self.enter(patch('switch_ops.session',self.fx.session))

    def enter(self,ctx):
        val=ctx.__enter__(); self.addCleanup(ctx.__exit__,None,None,None); return val

    def command(self,verb,*args):
        with redirect_stdout(io.StringIO()) as out:
            cli.main([verb,'switch','192.0.2.10',*args,'--json'])
        return json.loads(out.getvalue())

    def test_grammar_ip_only_before_io(self):
        for invalid in ('1','FOH','foh.local','https://192.0.2.10','192.0.2.0/24','224.0.0.1','0.0.0.0'):
            with self.subTest(invalid=invalid),self.assertRaises(argparse.ArgumentTypeError): cli.parse_words(['show','switch',invalid])
        for bad in ('configure switch 192.0.2.10 ports poe off','run switch 192.0.2.10 port 1-4 poe-cycle','configure switch 192.0.2.10 ip 192.0.2.0/24'):
            with self.assertRaises(ValueError): cli.parse_words(bad.split())
        self.assertEqual(cli.parse_words('show switch 2001:db8::1 ports 4,8-9 pvid'.split()).ports,[4,8,9])

    def test_show_and_profile_assignment(self):
        self.assertEqual(self.command('show')['name'],'demo')
        rows=self.command('show','ports'); self.assertEqual(rows[0]['profile'],['Admin']); self.assertEqual(rows[0]['untagged'],[1]); self.assertFalse(self.fx.posts)
        out=self.command('configure','port','8','profile','ndi'); self.assertEqual(out['profile'],'NDI'); self.assertEqual(oct(Path(out['before_image']).stat().st_mode & 0o777),'0o600')
        self.assertEqual(self.fx.posts,[('profile/port',{'portToProfile':{'vlanId':7,'profileType':'AV demo','Untaged':[8]}})])
        self.assertEqual(self.command('configure','port','8','profile','NDI')['result'],'unchanged')
        self.assertEqual(self.command('show','port','8','pvid'),[{'port':8,'pvid':7}]); self.assertEqual(self.fx.ports[4]['portVlanId'],1)

    def test_profile_guards_and_uncertain_result(self):
        for hazard in ('lag','peer','mismatch'):
            self.fx.lag=[8] if hazard=='lag' else []; self.fx.peer='bridge, router' if hazard=='peer' else ''; self.fx.profile[8]=7 if hazard=='mismatch' else 1
            with self.assertRaises(ValueError): self.command('configure','port','8','profile','NDI')
        self.assertEqual(self.fx.posts,[])
        for fault in ('missed-switch','timeout'):
            self.fx.posts.clear(); self.fx.profile[8]=1; self.fx.ports[8]['portVlanId']=1; self.fx.fault=fault
            with patch('switch_ssh.execute',side_effect=AssertionError('must not replay')), self.assertRaisesRegex(InvalidReadback,'No automatic replay'):
                self.command('configure','port','8','profile','NDI')
            self.assertEqual(len(self.fx.posts),1)

    def test_unlisted_devices_use_common_profile_contract(self):
        for model, release in (('M4250-26G4XF-PoE+', '13.0.10.0'), ('M9000-Lab', 'next-build')):
            with self.subTest(model=model, firmware=release):
                self.fx.model, self.fx.firmware = model, release
                self.fx.ports[8]['portVlanId'] = self.fx.profile[8] = 1
                self.fx.posts.clear()
                self.assertEqual(self.command('configure','port','8','profile','NDI')['vlan'], 7)
                self.assertEqual(self.command('show','port','8','profile')[0]['profile'], ['NDI'])
                self.assertEqual([p for p,_ in self.fx.posts], ['profile/port'])
        with patch.dict(os.environ, {'NETGEAR_AV_CERT_SHA256':'aa'*32}):
            del os.environ['NETGEAR_AV_CERT_SHA256']
            with self.assertRaisesRegex(InvalidReadback, 'verified :4443 leaf'):
                self.command('show','profiles')

    def test_absent_av_is_optional_only_for_a_general_port_table(self):
        request = self.fx.request
        failure = HTTPFailure('profile/list_ex', 404)
        def simulate(path, **kw):
            if kw.get('av') and path == 'profile/list_ex':
                if failure: raise failure
                return {'profileList':[{'vlanId':7, 'futurePortFormat':[]}]}
            return request(path, **kw)
        with patch.object(self.fx,'request',side_effect=simulate), redirect_stderr(io.StringIO()) as err:
            self.assertIsNone(self.command('show','ports')[0]['profile'])
            self.assertIn('switch-side data only', err.getvalue())
            with self.assertRaises(HTTPFailure): self.command('show','profiles')
            failure = None
            with self.assertRaisesRegex(InvalidReadback, 'tagged/untagged'):
                self.command('configure','port','8','profile','NDI')
            failure = HTTPFailure('login',403)
            with self.assertRaises(HTTPFailure): self.command('show','ports')
        self.assertFalse(self.fx.posts)

    def test_versioned_profile_read_and_write_through_both_entry_points(self):
        # Synthetic wire difference only; neither endpoint is shipped as vendor support.
        self.fx.model, self.fx.firmware = 'M9000-Lab', 'v20.10.1'
        rules = {('av','GET','profile/list_ex'): (Variant(Wire(path='test/profiles', decode=lambda r: {'profileList':r['items']}), family='M9000', since=(20,10)),),
                 ('av','POST','profile/port'): (Variant(Wire(path='test/assign', encode=lambda q,b: ({'v':2}, {'assignment':b['portToProfile']})), model='M9000-Lab'),)}
        request = self.fx.request
        sent = []
        def alternate(path, **kw):
            if kw.get('av'):
                if path == 'test/profiles': return {'items':request('profile/list_ex', av=True)['profileList']}
                if path == 'test/assign':
                    sent.append((kw['query'],kw['data']))
                    return request('profile/port', av=True, data={'portToProfile':kw['data']['assignment']})
                if path != 'sw_lag_cfg_ex': self.fail('unexpected AV route: '+path)
            return request(path, **kw)
        with patch.dict(VARIANTS,rules), patch.object(self.fx,'request',side_effect=alternate):
            self.assertEqual(self.command('configure','port','8','profile','NDI')['result'], 'verified in running config')
            self.assertEqual(sent, [({'v':2},{'assignment':{'vlanId':7,'profileType':'AV demo','Untaged':[8]}})])
            self.assertEqual(self.command('show','name')['name'], 'demo')
            # Run the standalone capture main too; it must still require the serial and separate AV session.
            def raw(conn,path,token=None,*,data=None,av_session=None,**kw):
                if path == 'login': return {'login':{'token':'rest'}} if 'login' in data else {'user':{'session':'av'}}
                if path == 'logout': return {'resp':{'respCode':0}}
                return alternate(path, av=av_session=='av', data=data, **kw)
            args = ['switch_read.py','192.0.2.10','--user','admin','--expect-serial','hardware1','--av-profile-pin','aa'*32]
            with patch.object(switch_read,'PeerConnection'), patch.object(switch_read,'request',side_effect=raw), patch.object(sys,'argv',args), redirect_stdout(io.StringIO()) as out:
                switch_read.main()
            snap = json.loads(out.getvalue())
            self.assertIn(8, next(r for r in snap['profile/list_ex']['profileList'] if r['name']=='NDI')['untagged'])

    def test_unsupported_write_is_not_reported_as_sent(self):
        with patch.dict(VARIANTS,{('rest','POST','device_name'):(Variant(None, family='M4250'),)}):
            self.assertEqual(self.command('show','name')['name'], 'demo')
            with self.assertRaisesRegex(InvalidReadback,'^unsupported command format'):
                self.command('configure','name','new')
        self.assertFalse(self.fx.posts)
        self.fx.power[9]['unclassifiedSetting'] = 40
        with self.assertRaisesRegex(InvalidReadback,'unrecognized full-record settings'):
            self.command('configure','ports','8-9','poe','off')
        self.assertFalse(self.fx.posts)  # Check every port before the first replacement write.
        self.fx.vlans[7]['igmpConfig']['unclassifiedSetting'] = True
        with self.assertRaisesRegex(InvalidReadback,'unrecognized igmpConfig settings'):
            self.command('configure','vlan','7','igmp','off')
        self.assertFalse(self.fx.posts)

    def test_scoped_changes_actions_and_backup(self):
        self.command('configure','name','test'); self.assertEqual(self.fx.name,{'name':'test','location':'shop'})
        self.command('configure','ports','8-9','label','FoH video'); self.assertEqual(self.fx.ports[4]['description'],'p4'); self.assertEqual(self.fx.ports[9]['description'],'FoH video')
        self.command('configure','vlan','7','igmp','off'); self.assertEqual(self.fx.vlans[7]['igmpConfig'],{'igmpState':False}); self.assertTrue(self.fx.vlans[7]['voiceVlanState'])
        self.command('configure','vlan','20','create','Show Control'); self.assertEqual([r['vlan'] for r in self.command('show','vlans')],[1,7,20])
        self.command('configure','port','8','poe','off'); self.assertFalse(self.fx.power[8]['enable']); self.assertTrue(self.fx.power[9]['enable'])
        with self.assertRaises(InvalidReadback): self.command('run','port','8','poe-cycle')
        self.command('run','port','9','poe-cycle'); self.assertTrue(self.fx.posts[-1][1]['poePortConfig']['reset'])
        with self.assertRaises(InvalidReadback): self.command('run','reboot')
        self.assertFalse(self.command('show','saved')['running_matches_startup']); self.command('run','save'); self.assertTrue(self.command('show','saved')['running_matches_startup'])
        path=self.home/'backup.json'; self.command('run','backup',str(path)); self.assertIn('startup',json.loads(path.read_text()))
        with self.assertRaises(FileExistsError): self.command('run','backup',str(path))

    def test_auth_refusal_not_a_fallback(self):
        with patch('netgear_av.session',side_effect=HTTPFailure('login',401)), patch('switch_ssh.execute',side_effect=AssertionError('wrong fallback')), self.assertRaises(HTTPFailure):
            self.command('show')
        with patch('netgear_av.session',side_effect=ConnectionRefusedError()),patch('switch_ssh.execute',return_value={'source':'SSH'}) as fallback:
            self.assertEqual(self.command('show')['source'],'SSH'); fallback.assert_called_once()

    def test_vlan_ranges_and_unknown_schema(self):
        self.assertEqual(vlan_catalog('vlan database\n vlan 7-9,20\n vlan name 20 "show"\n vlan routing 7 1\nexit'),{1,7,8,9,20})
        with self.assertRaises(ValueError): vlan_catalog('vlan database\nvlan 7\n')


MANAGEMENT = '''IPv4 Management Interface...................... vlan 1
IP Address..................................... 192.0.2.10
Subnet Mask.................................... 255.255.255.0
Method......................................... Manual
Default Gateway................................ 192.0.2.1
Source Interface............................... vlan 1'''
VERSION = 'System Description...... NETGEAR M4250-26G4XF-PoE+\nSerial Number........... hardware1'


class Transcript:
    def __init__(self,new=False): self.new=new; self.commands=[]; self.last='#'
    def command(self,cmd):
        self.commands.append(cmd)
        if cmd=='show version': return VERSION
        if cmd=='show ip management': return MANAGEMENT.replace('.10','.20') if self.new else MANAGEMENT
        if cmd=='show running-config': return 'ip management vlan 1 192.0.2.10 255.255.255.0'
        if cmd=='configure': self.last='(Config)#'; return ''
        if cmd.startswith('ip management vlan'): raise ssh.Unavailable('old connection closed')
        raise AssertionError(cmd)
    def close(self): pass
    def __enter__(self): return self
    def __exit__(self,*a): pass


class Management(unittest.TestCase):
    def test_change_once_then_verify_using_original_host_key_and_serial(self):
        cmd=cli.parse_words('configure switch 192.0.2.10 IP 192.0.2.20/24'.split()); opts=argparse.Namespace(user='admin',expect_serial=None)
        old,new=Transcript(),Transcript(True)
        with patch('switch_ssh.check_candidate'), patch('switch_ssh.Console',return_value=new) as connect:
            result=ssh.move(old,cmd,VERSION,opts,None)
        self.assertEqual(result['new_ip'],'192.0.2.20/24'); self.assertEqual(old.commands.count('ip management vlan 1 192.0.2.20 255.255.255.0'),1)
        connect.assert_called_once_with('192.0.2.20','admin',None,original='192.0.2.10')
        with patch('switch_ssh.check_candidate',side_effect=InvalidReadback('address occupied')),self.assertRaisesRegex(InvalidReadback,'occupied'):
            ssh.move(old,cmd,VERSION,opts,None)
        self.assertEqual(old.commands.count('configure'),1)

    def test_ssh_does_not_move_a_different_interface(self):
        cmd=cli.parse_words('configure switch 192.0.2.11 ip 192.0.2.20/24'.split()); old=Transcript()
        with self.assertRaisesRegex(InvalidReadback,'static in-band'): ssh.move(old,cmd,VERSION,None,None)
        self.assertNotIn('configure',old.commands)


if __name__=='__main__': unittest.main()
