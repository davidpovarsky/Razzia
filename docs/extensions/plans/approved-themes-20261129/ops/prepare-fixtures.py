#!/usr/bin/env python3
import argparse,http.cookiejar,json,secrets,time,urllib.request,urllib.error
from qa_settings import *
p=argparse.ArgumentParser();p.add_argument('--catalogue',nargs='*',default=['royal-quiz','neon-arcade','mystery-noir','sports-arena','magic-storybook','retro-tv','classroom','family-mixup']);args=p.parse_args();require_owner()
active=load(QA/'current-active.json');assert active['success'] and active['owner']==OWNER and active['root']==str(ROOT) and active['configPath']==str(CONFIG)
verify_source(load(run_directory(active['run'])/'source-after.json'))
origin='http://127.0.0.1:'+str(FRONT_PORT)
cookies=http.cookiejar.CookieJar();opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cookies))
state_path=QA/('synthetic-account-'+active['run']+'.json')
if state_path.exists():state=load(state_path);assert state['origin']==origin
else:
 state={'origin':origin,'email':'approved-themes-qa-'+secrets.token_hex(8)+'@example.invalid','password':'Synthetic-'+secrets.token_urlsafe(20)+'-Aa1!','games':{}}
 write_json(state_path,state,private=True)
def request(path,data,token=None,expected=200):
 headers={'Content-Type':'application/json'}
 if token:headers['Authorization']='Bearer '+token
 req=urllib.request.Request(origin+path,data=json.dumps(data).encode(),headers=headers,method='POST')
 try:
  with opener.open(req,timeout=30) as res:
   body=res.read();assert res.status==expected,(path,res.status);return json.loads(body) if body else None
 except urllib.error.HTTPError as error:
  # Never echo credentials, cookies or response payloads.
  raise RuntimeError(path+' HTTP '+str(error.code)) from None
if not state.get('registered'):
 request('/api/accounts/register',{'email':state['email'],'password':state['password']},expected=202)
 mail=load(CONFIG/'test-mail.json');code=mail[state['email'].lower()]['code']
 request('/api/accounts/verify',{'email':state['email'],'password':state['password'],'code':code})
 state['registered']=True;write_json(state_path,state,private=True)
session=request('/api/accounts/login',{'email':state['email'],'password':state['password']})
state['token']=session['token'];state['cookies']=[{'name':c.name,'value':c.value,'domain':c.domain,'path':c.path,'httpOnly':bool(c.has_nonstandard_attr('HttpOnly')),'secure':c.secure,'sameSite':'Lax'} for c in cookies]
write_json(state_path,state,private=True)
for game in args.catalogue:
 if game not in ['royal-quiz','neon-arcade','mystery-noir','sports-arena','magic-storybook','retro-tv','classroom','family-mixup']:raise RuntimeError('Fixture catalogue not approved')
 if game not in state['games']:
  installed=request('/api/extensions/catalogue/'+game+'/install',{},state['token'],201)
  state['games'][game]={'quizzId':installed['quizzId'],'editorPath':'/manager/quizz/'+installed['quizzId']}
  write_json(state_path,state,private=True)
state['preparedAt']=time.time();state['run']=active['run'];state['owner']=OWNER;write_json(state_path,state,private=True);write_json(QA/'synthetic-account.json',state,private=True)
print(json.dumps({'success':True,'statePath':str(state_path),'origin':origin,'games':state['games'],'productionChanged':False}))
