#!/usr/bin/env python3
"""Dedicated support extension; never routed to existing game IVR."""
import base64, hashlib, hmac, json, os, secrets, sys, tempfile, time, urllib.request
from pathlib import Path
from importlib.util import module_from_spec, spec_from_file_location

_audio_spec = spec_from_file_location("tadazz_support_audio", Path(__file__).with_name("support-audio.py"))
_audio = module_from_spec(_audio_spec)
_audio_spec.loader.exec_module(_audio)

CONFIG = Path('/etc/tadazz-ai-support/voice.json')
PROMPTS = Path('/opt/tadazz-ai-support/prompts')
TOPICS = {'phone','join','billing','save','audio','launch','editor','clarify','scope','human','denied','limit','linked'}
class AGI:
    def __init__(self):
        self.env={}
        while True:
            line=sys.stdin.readline().strip()
            if not line: break
            key,_,value=line.partition(':')
            self.env[key]=value.strip()
    def cmd(self,s):
        print(s,flush=True)
        r=sys.stdin.readline()
        if not r or r.startswith('511'): raise EOFError('hangup')
        return r
    def prompt(self,lang,topic,escape_digits=""):
        topic=topic if topic in TOPICS else "human"
        path=PROMPTS/lang/topic
        return self.cmd('STREAM FILE '+str(path)+' "'+escape_digits+'"')
    def digits(self,lang,topic,count):
        r=self.cmd('GET DATA '+str(PROMPTS/lang/topic)+' 12000 '+str(count))
        return r.partition('result=')[2].split(' ',1)[0].strip()
def post(conf,path,body):
    raw=json.dumps(body,separators=(',',':')).encode()
    ts=str(int(time.time()*1000)); nonce=secrets.token_hex(16)
    # Canonical format is defined by protocol.mjs; use exact same bytes.
    signed=('\n'.join(['tadazz-support-v1','gateway','POST',path,ts,nonce])+'\n').encode()+raw
    sig=hmac.new(conf['gateway_key'].encode(),signed,hashlib.sha256).hexdigest()
    req=urllib.request.Request(conf['base_url'].rstrip('/')+path,data=raw,method='POST',headers={'Content-Type':'application/json','X-Tas-Time':ts,'X-Tas-Nonce':nonce,'X-Tas-Signature':sig})
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*args,**kwargs): return None
    if not (conf['base_url'].startswith('https://') or conf['base_url'].startswith('http://127.0.0.1:')):raise ValueError('Unsafe gateway URL')
    with urllib.request.build_opener(NoRedirect()).open(req,timeout=15) as r:
        limit=_audio.MAX_RESPONSE_BYTES if path=='/internal/voice/turn' else 65536
        data=r.read(limit+1)
        if len(data)>limit:raise ValueError('Support response exceeds bound')
        return json.loads(data)
def run():
    agi=AGI()
    conf=json.loads(CONFIG.read_text())
    actor=agi.env.get('agi_uniqueid','')
    if not actor or any(c not in 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-' for c in actor):return
    if len(sys.argv)>1 and sys.argv[1]=='end':
        try:post(conf,'/internal/voice/end',{'actor':actor,'seconds':min(720,max(0,int(sys.argv[2])))})
        except Exception:pass
        return
    lang='en'; start=time.monotonic()
    manifest=json.loads((PROMPTS/'review-manifest.json').read_text())
    if manifest.get('approved') is not True:return
    for item in manifest.get('files',[]):
        if item.get('lang') not in ('he','en') or item.get('topic') not in TOPICS|{'welcome','code'}:return
        file=PROMPTS/item['lang']/(item['topic']+'.wav')
        if not file.is_file() or hashlib.sha256(file.read_bytes()).hexdigest()!=item.get('sha256'):return
    if len(manifest.get('files',[]))!=2*(len(TOPICS)+2):return
    try:
        agi.cmd('ANSWER')
        agi.cmd('SET AUTOHANGUP 90')
        lang='he' if agi.digits('en','welcome',1)=='2' else 'en'
        code=agi.digits(lang,'code',10)
        r=post(conf,'/internal/voice/begin',{'actor':actor,'code':code})
        if not r.get('ok'):
            agi.prompt(lang,'denied');return
        remaining=min(720,max(1,int((r['deadline']-time.time()*1000)/1000)))
        agi.cmd('SET AUTOHANGUP '+str(remaining))
        agi.prompt(lang,'linked')
        with tempfile.TemporaryDirectory(prefix='tas-',dir='/dev/shm') as d:
            for i in range(30):
                if time.monotonic()-start>710:break
                file=Path(d)/'turn'
                agi.cmd('RECORD FILE '+str(file)+' wav "#" 12000 0 BEEP s=3')
                wav=file.with_suffix('.wav')
                if not wav.is_file() or wav.stat().st_size>200000:break
                data=wav.read_bytes()
                wav.unlink()
                answer=post(conf,'/internal/voice/turn',{'actor':actor,'eventId':str(i),'audio':base64.b64encode(data).decode(),'lang':lang})
                try:
                    _,stop=_audio.play_response(agi,lang,answer,d)
                except ValueError:
                    agi.prompt(lang,'human');break
                if stop:break
    except (EOFError, OSError, ValueError):
        pass
if __name__=='__main__':run()
