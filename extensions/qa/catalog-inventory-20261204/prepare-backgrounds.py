from pathlib import Path
import subprocess,json,hashlib,os,datetime
q=Path(__file__).resolve().parent;root=q.parents[2]
tool=json.loads((q/'tooling-receipt.json').read_text());env=dict(os.environ,LD_LIBRARY_PATH=tool['libraryPath'])
site=Path('/mnt/development/projects/tadazz-security-on592-assets-20261204-44c78323/site')
selection=json.loads((q/'background-selection.json').read_text())['items']
output=root/'packages/web/public/tadazz-show/library/20261204/backgrounds';output.mkdir(parents=True,exist_ok=True)
names=[
 ('crowd','Spotlight Purple','celebration',['Purple','Spotlight']),
 ('quiz','Midnight Quiz','mystery',['Navy','Art Deco']),
 ('story','Woodland Story','calm',['Green','Story']),
 ('picture','Picture Play','playful',['Blue','Geometric']),
 ('truth','Teal Discovery','neutral',['Teal','Geometric']),
 ('finale','Finale Lights','dramatic',['Plum','Spotlight']),
 ('family','Family Celebration','playful',['Rose','Bunting']),
 ('classroom','Learning Blue','neutral',['Blue','Science']),
 ('team','Together Teal','calm',['Teal','Team']),
 ('crystal','Crystal Future','mystery',['Navy','Geometric']),
 ('carnival','Carnival Party','celebration',['Purple','Bunting'])]
report={'schema':1,'startedAtUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'items':[],'complete':False}
for item,(key,title,mood,tags) in zip(selection,names,strict=True):
 original=site/item['url'].lstrip('/')
 assert hashlib.sha256(original.read_bytes()).hexdigest()==item['sha256']
 file=output/('tadazz-'+key+'.webp')
 filters='scale=1600:900:force_original_aspect_ratio=increase,crop=1600:900'
 if key=='carnival':filters+=',colorchannelmixer=rr=0.7:gg=0.7:bb=0.7'
 subprocess.run([tool['binary'],'-y','-v','error','-nostdin','-threads','1','-filter_threads','1','-i',str(original),'-vf',filters,'-frames:v','1','-c:v','libwebp','-quality','88','-compression_level','6',str(file)],capture_output=True,text=True,env=env,check=True)
 data=file.read_bytes()
 report['items'].append({'id':'tadazz-background-'+key,'title':title,'category':'background','moods':[mood],'tags':tags,'url':'/tadazz-show/library/20261204/backgrounds/'+file.name,'file':str(file.relative_to(root)),'format':'image/webp','width':1600,'height':900,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest(),'creator':'Tadazz original artwork','license':'Owner-Authorized-Original','sourceUrl':item['url'],'sourceSha256':item['sha256'],'sourceBytes':item['bytes'],'provenance':item['provenance'][0],'preparation':{'aspect':'16:9','width':1600,'height':900,'format':'WebP','quality':88,'compressionLevel':6,'colorGain':0.7 if key=='carnival' else 1,'reason':'Prepare an optional library copy with bounded size; original/default art is unchanged. Carnival margin decorations needed lower brightness for a white-text contrast margin.'},'visualMoodBasis':'Curator visual review of actual artwork; mood is an editorial choice, not a source-license claim.'})
 print(json.dumps({'prepared':key,'bytes':len(data)}),flush=True)
report['complete']=True;report['finishedAtUtc']=datetime.datetime.now(datetime.timezone.utc).isoformat()
(q/'prepared-backgrounds.json').write_text(json.dumps(report,indent=2)+'\n')
