from pathlib import Path
import subprocess,json,hashlib,os,re,math,array,sys,wave,zipfile,datetime
q=Path(__file__).resolve().parent
root=q.parents[2]
tools=json.loads((q/'tooling-receipt.json').read_text())
env=dict(os.environ,LD_LIBRARY_PATH=tools['libraryPath'])
ff=tools['binary'];probe=tools['ffprobe']
public=root/'packages/web/public/tadazz-show/library/20261204'
(public/'music').mkdir(parents=True,exist_ok=True);(public/'sfx').mkdir(exist_ok=True)
raw=q/'selected-sfx-originals';raw.mkdir(exist_ok=True)
sfx=json.loads((q/'sfx-selection.json').read_text())['items']
music=json.loads((q/'candidate-selection.json').read_text())['music']
downloads={x['id']:x for x in json.loads((q/'candidate-downloads.json').read_text())['items']}
report={'schema':1,'startedAtUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'tool':tools['version'],'items':[],'complete':False}
def checkpoint(): (q/'processed-assets.json').write_text(json.dumps(report,indent=2)+'\n')
def info(file):
 result=subprocess.run([probe,'-v','error','-show_entries','format=duration,size:stream=codec_name,sample_rate,channels,channel_layout','-of','json',str(file)],capture_output=True,text=True,env=env,check=True)
 return json.loads(result.stdout)
def loudness(file,filterText):
 result=subprocess.run([ff,'-hide_banner','-nostdin','-threads','1','-filter_threads','1','-i',str(file),'-vn','-af',filterText,'-f','null','-'],capture_output=True,text=True,env=env,check=True)
 match=re.findall(r'\{[\s\S]*?\}',result.stderr)
 return json.loads(match[-1])
for item in sfx:
 try:
  archive=zipfile.ZipFile(q/downloads[item['pack']]['file'])
  data=archive.read(item['archivePath'])
  original=raw/(item['id']+'.ogg');original.write_bytes(data)
  sourceInfo=info(original);channels=int(sourceInfo['streams'][0]['channels'])
  result=subprocess.run([ff,'-v','error','-nostdin','-threads','1','-i',str(original),'-vn','-ar','44100','-ac',str(channels),'-f','f32le','-'],capture_output=True,env=env,check=True)
  samples=array.array('f');samples.frombytes(result.stdout)
  if sys.byteorder!='little':samples.byteswap()
  sampleRate=44100;frames=len(samples)//channels
  active=[i for i in range(frames) if max(abs(samples[i*channels+c]) for c in range(channels))>=0.001]
  if not active:raise ValueError('Candidate contains no signal above -60 dBFS')
  first=max(0,active[0]-round(.01*sampleRate));end=min(frames,active[-1]+1+round(.03*sampleRate))
  selected=array.array('f',samples[first*channels:end*channels])
  outputFrames=end-first;fadeIn=max(1,round(.003*sampleRate));fadeOut=max(1,round(.01*sampleRate))
  for i in range(outputFrames):
   envelope=min(1,i/fadeIn,(outputFrames-1-i)/fadeOut)
   for c in range(channels):selected[i*channels+c]*=envelope
  peak=max(abs(v) for v in selected);rms=math.sqrt(sum(v*v for v in selected)/len(selected))
  gain=min(4.0,10**(-25/20)/rms,10**(-9/20)/peak)
  pcm=array.array('h',(round(max(-1,min(1,v*gain))*32767) for v in selected))
  if sys.byteorder!='little':pcm.byteswap()
  output=public/'sfx'/(item['id']+'.wav')
  with wave.open(str(output),'wb') as w:w.setnchannels(channels);w.setsampwidth(2);w.setframerate(sampleRate);w.writeframes(pcm.tobytes())
  outputData=output.read_bytes()
  report['items'].append({**item,'kind':'sfx','sourceFile':str(original.relative_to(q)),'sourceSha256':hashlib.sha256(data).hexdigest(),'sourceBytes':len(data),'sourceInfo':sourceInfo,'file':str(output.relative_to(root)),'url':'/tadazz-show/library/20261204/sfx/'+output.name,'sha256':hashlib.sha256(outputData).hexdigest(),'bytes':len(outputData),'durationSeconds':outputFrames/sampleRate,'format':'audio/wav','sampleRate':sampleRate,'channels':channels,'loop':False,'normalization':{'method':'Decoded PCM signal RMS with peak cap for short one-shots (not integrated LUFS).','targetRmsDbfs':-25,'maximumPeakDbfs':-9,'gainDb':20*math.log10(gain),'actualRmsDbfs':20*math.log10(rms*gain),'actualPeakDbfs':20*math.log10(peak*gain),'trimStartSeconds':first/sampleRate,'trimEndSeconds':(frames-end)/sampleRate,'silenceThresholdDbfs':-60,'retainedLeadSeconds':.01,'retainedTailSeconds':.03,'fadeInSeconds':.003,'fadeOutSeconds':.01},'license':'CC0-1.0','creator':'Kenney','sourcePage':downloads[item['pack']]['sourcePage'],'sourceArchiveSha256':downloads[item['pack']]['sha256'],'licenseFile':downloads[item['pack']]['licenseFiles'][0]['snapshot'],'listening':'not-assessed-model-has-no-audio-input'})
  checkpoint();print(json.dumps({'processed':item['id'],'kind':'sfx','duration':outputFrames/sampleRate,'peakDbfs':20*math.log10(peak*gain)}),flush=True)
 except Exception as error:
  report['items'].append({'id':item['id'],'kind':'sfx','error':str(error)});checkpoint();print(json.dumps({'failed':item['id'],'error':str(error)}),flush=True)
for item in music:
 try:
  original=q/downloads[item['id']]['file']
  measured=loudness(original,'loudnorm=I=-20:LRA=50:TP=-3:print_format=json')
  second='loudnorm=I=-20:LRA=50:TP=-3:measured_I='+measured['input_i']+':measured_LRA='+measured['input_lra']+':measured_TP='+measured['input_tp']+':measured_thresh='+measured['input_thresh']+':offset='+measured['target_offset']+':linear=true:print_format=json'
  output=public/'music'/(item['id']+'.mp3')
  command=[ff,'-y','-hide_banner','-nostdin','-threads','1','-filter_threads','1','-i',str(original),'-vn','-af',second,'-ar','44100','-c:a','libmp3lame','-q:a','2','-map_metadata','-1',str(output)]
  result=subprocess.run(command,capture_output=True,text=True,env=env,check=True)
  applied=json.loads(re.findall(r'\{[\s\S]*?\}',result.stderr)[-1])
  finalInfo=info(output);finalMeasure=loudness(output,'loudnorm=I=-20:LRA=50:TP=-3:print_format=json')
  data=output.read_bytes()
  report['items'].append({'id':item['id'],'kind':'music','title':item['file'].replace('.mp3','').replace('_',' ').title(),'sourceFile':downloads[item['id']]['file'],'sourceSha256':downloads[item['id']]['sha256'],'sourceBytes':downloads[item['id']]['bytes'],'file':str(output.relative_to(root)),'url':'/tadazz-show/library/20261204/music/'+output.name,'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data),'durationSeconds':float(finalInfo['format']['duration']),'format':'audio/mpeg','sampleRate':int(finalInfo['streams'][0]['sample_rate']),'channels':finalInfo['streams'][0]['channels'],'sourcePage':item['sourcePage'],'sourceDownloadUrl':item['downloadUrl'],'creator':item['creator'],'license':'CC0-1.0','sourcePageSha256':item['sourcePageSha256'],'normalization':{'method':'Two-pass FFmpeg EBU R128 loudnorm, linear when possible, preserve dynamics with LRA target 50, encoded MP3 verified again.','targetIntegratedLufs':-20,'maximumTruePeakDbtp':-3,'sourceMeasurement':measured,'appliedMeasurement':applied,'encodedMeasurement':finalMeasure},'moods':[],'seamlessLoop':None,'listening':'not-assessed-model-has-no-audio-input'})
  checkpoint();print(json.dumps({'processed':item['id'],'kind':'music','duration':finalInfo['format']['duration'],'encodedI':finalMeasure['input_i'],'encodedTP':finalMeasure['input_tp']}),flush=True)
 except Exception as error:
  report['items'].append({'id':item['id'],'kind':'music','error':str(error)});checkpoint();print(json.dumps({'failed':item['id'],'error':str(error)}),flush=True)
report['complete']=True;report['finishedAtUtc']=datetime.datetime.now(datetime.timezone.utc).isoformat();report['passed']=all('error' not in item for item in report['items']);checkpoint()
