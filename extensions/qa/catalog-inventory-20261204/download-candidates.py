from pathlib import Path
import urllib.request,urllib.parse,http.cookiejar,json,re,hashlib,datetime,zipfile,io
q=Path(__file__).resolve().parent
selection=json.loads((q/'candidate-selection.json').read_text())
target=q/'candidate-originals';target.mkdir(exist_ok=True)
opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def fetch(url,limit,referer=None):
 headers={'User-Agent':'Mozilla/5.0 TadazzAssetReview'}
 if referer:headers['Referer']=referer
 with opener.open(urllib.request.Request(url,headers=headers),timeout=25) as r:
  body=r.read(limit+1)
  if len(body)>limit:raise ValueError('Download exceeds bounded candidate budget')
  return body,r.status,r.url,r.headers.get('Content-Type')
report={'schema':1,'startedAtUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'items':[],'complete':False}
def save(): (q/'candidate-downloads.json').write_text(json.dumps(report,indent=2)+'\n')
for item in selection['sfxPacks']:
 try:
  html=(q/'source-pages'/(item['id']+'.html')).read_text()
  downloadId=re.search("data-download-id='([^']+)'",html).group(1)
  link,_,_,_=fetch('https://kenney.nl/download-link/'+downloadId,100000,item['sourcePage'])
  payload=json.loads(link)
  url=payload.get('url')
  if not isinstance(url,str):raise ValueError('Official download response has no URL; keys='+','.join(payload))
  body,status,final,kind=fetch(url,15*1024*1024,item['sourcePage'])
  filename=item['id']+'.zip';(target/filename).write_bytes(body)
  archive=zipfile.ZipFile(io.BytesIO(body))
  names=archive.namelist()
  licenses=[]
  for name in names:
   if 'license' in name.lower() and not name.endswith('/'):
    data=archive.read(name)
    if len(data)<100000:
     licenseName=item['id']+'-'+Path(name).name
     (q/'source-pages'/licenseName).write_bytes(data)
     licenses.append({'archivePath':name,'snapshot':'source-pages/'+licenseName,'sha256':hashlib.sha256(data).hexdigest(),'text':data.decode('utf8',errors='replace')})
  row={'id':item['id'],'status':status,'file':'candidate-originals/'+filename,'bytes':len(body),'sha256':hashlib.sha256(body).hexdigest(),'sourcePage':item['sourcePage'],'downloadUrlWithoutQuery':urllib.parse.urlunsplit(urllib.parse.urlsplit(final)._replace(query='',fragment='')),'contentType':kind,'archiveFiles':names,'licenseFiles':licenses}
  report['items'].append(row);save();print(json.dumps({'id':item['id'],'bytes':len(body),'entries':len(names),'licenses':len(licenses)}),flush=True)
 except Exception as error:
  report['items'].append({'id':item['id'],'error':str(error)});save();print(json.dumps({'id':item['id'],'error':str(error)}),flush=True)
for item in selection['music']:
 try:
  body,status,final,kind=fetch(item['downloadUrl'],8*1024*1024,item['sourcePage'])
  (target/item['file']).write_bytes(body)
  report['items'].append({'id':item['id'],'file':'candidate-originals/'+item['file'],'sourcePage':item['sourcePage'],'downloadUrl':final,'status':status,'bytes':len(body),'sha256':hashlib.sha256(body).hexdigest(),'contentType':kind});save();print(json.dumps({'id':item['id'],'bytes':len(body)}),flush=True)
 except Exception as error:
  report['items'].append({'id':item['id'],'error':str(error)});save();print(json.dumps({'id':item['id'],'error':str(error)}),flush=True)
report['complete']=True;report['finishedAtUtc']=datetime.datetime.now(datetime.timezone.utc).isoformat();save()
