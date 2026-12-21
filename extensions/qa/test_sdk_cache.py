import copy,hashlib,importlib.util,json,os,pathlib,subprocess,sys,tempfile,unittest
from types import SimpleNamespace
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parents[2]
sys.dont_write_bytecode=True
spec=importlib.util.spec_from_file_location("sdk_cache_under_test",ROOT/"extensions/qa/_sdk_cache.py")
sdk=importlib.util.module_from_spec(spec);spec.loader.exec_module(sdk)
class CacheContracts(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory(prefix="tadazz-sdk-contract-")
  self.base=pathlib.Path(self.tmp.name);self.cache=self.base/"cache";self.cache.mkdir()
  self.source={"extensions/src/mcp-app/package.json":b'{"dependencies":{"@modelcontextprotocol/server":"2.4.0"}}\n',"extensions/src/mcp-app/pnpm-lock.yaml":b"lockfileVersion: '9.0'\n","extensions/qa/_sdk_cache.py":pathlib.Path(sdk.__file__).read_bytes()}
  for relative,raw in self.source.items():
   if relative.endswith("_sdk_cache.py"):continue
   (self.cache/pathlib.PurePosixPath(relative).name).write_bytes(raw)
  for name in ("server","client","core"):
   p=self.cache/"node_modules/@modelcontextprotocol"/name/"package.json";p.parent.mkdir(parents=True);p.write_text('{"version":"2.4.0"}')
  (self.cache/"node_modules/safe-link").symlink_to("../package.json")
  self.manifest={"format":"tadazz-sdk-cache-v1","environmentKind":"fresh-frozen-lock","qaImage":"sha256:"+"a"*64,"sourceSha":"b"*40,"platform":"linux","architecture":"arm64","nodeVersion":"v24.22.2","pnpmVersion":"12.18.0","inputHashes":{k:hashlib.sha256(v).hexdigest() for k,v in self.source.items() if not k.endswith("_sdk_cache.py")},"frozenLockfile":True,"lifecycleScriptsExecuted":False,"pnpmHooksExecuted":False,"sdkVersions":{"server":"2.4.0","client":"2.4.0","core":"2.4.0"}}
  self.rehash()
 def tearDown(self):self.tmp.cleanup()
 def rehash(self):
  entries={};size=0;links=0
  for p in self.cache.rglob("*"):
   if p.is_symlink():entries[p.relative_to(self.cache).as_posix()]="link:"+os.readlink(p);links+=1
   elif p.is_file():
    raw=p.read_bytes();entries[p.relative_to(self.cache).as_posix()]=hashlib.sha256(raw).hexdigest();size+=len(raw)
  self.manifest.update(entries=entries,entryCount=len(entries),symlinkCount=links,fileBytes=size,treeSha256=hashlib.sha256(json.dumps(entries,sort_keys=True).encode()).hexdigest())
 def args(self):
  path=self.base/"manifest.json";path.write_text(json.dumps(self.manifest,sort_keys=True))
  return SimpleNamespace(sdk_cache_manifest=path,sdk_cache_sha256=hashlib.sha256(path.read_bytes()).hexdigest(),sdk_cache_path="/home/ubuntu/tadazz-qa-sdk-contract/cache")
 def git(self,argv,**kw):
  self.assertEqual(argv[:2],["git","show"])
  return self.source[argv[2].split(":",1)[1]]
 def config(self):
  with patch.object(sdk.subprocess,"check_output",side_effect=self.git):
   return sdk.load_cache_config(self.args(),ROOT,"c"*40)
 def remote(self,config=None,image=None):
  config=copy.deepcopy(config or self.config());config["path"]=str(self.cache)
  evidence=self.base/"evidence";evidence.mkdir(exist_ok=True)
  config["qaContainer"]="tadazz-qa-source-contract";config["evidenceRoot"]=str(evidence)
  if image is None:image={"Id":self.manifest["qaImage"],"Os":"linux","Architecture":"arm64"}
  def docker(argv,**kw):
   self.assertEqual(argv[:3],["docker","image","inspect"])
   return json.dumps([image]).encode()
  ns={}
  with patch.object(subprocess,"check_output",side_effect=docker):
   exec(sdk.render_cache_remote("import hashlib,json,pathlib,subprocess\nc=CONFIG\n",{"sdkCache":config}),ns)
  return ns,config
 def test_historical_mode_has_no_new_cache_or_remote_read(self):
  args=SimpleNamespace(sdk_cache_manifest=None,sdk_cache_sha256=None,sdk_cache_path=None)
  with patch.object(subprocess,"check_output",side_effect=AssertionError("Unexpected command")):
   self.assertIsNone(sdk.load_cache_config(args,ROOT,"c"*40))
   ns={};exec(sdk.render_cache_remote("import hashlib,json,pathlib,subprocess\nc=CONFIG\n",{}),ns)
   original={"passed":False};self.assertIs(ns["sdk_cache_receipt"](original),original)
 def test_partial_explicit_arguments_fail(self):
  args=self.args();args.sdk_cache_sha256=None
  with self.assertRaises(ValueError):sdk.load_cache_config(args,ROOT,"c"*40)
 def test_invalid_or_changed_manifest_pin_fails(self):
  for value in ("tag", "A"*64,"0"*64):
   args=self.args();args.sdk_cache_sha256=value
   with self.assertRaises(ValueError):sdk.load_cache_config(args,ROOT,"c"*40)
 def test_manifest_path_traversal_fails(self):
  self.manifest["entries"]["../outside"]="0"*64;self.manifest["entryCount"]+=1
  self.manifest["treeSha256"]=hashlib.sha256(json.dumps(self.manifest["entries"],sort_keys=True).encode()).hexdigest()
  with self.assertRaises(AssertionError):self.config()
 def test_manifest_escaping_link_fails(self):
  self.manifest["entries"]["node_modules/safe-link"]="link:../../outside"
  self.manifest["treeSha256"]=hashlib.sha256(json.dumps(self.manifest["entries"],sort_keys=True).encode()).hexdigest()
  with self.assertRaises(AssertionError):self.config()
 def test_duplicate_manifest_keys_fail(self):
  args=self.args();raw=args.sdk_cache_manifest.read_bytes()
  raw=b'{"format":"duplicate",'+raw[1:];args.sdk_cache_manifest.write_bytes(raw);args.sdk_cache_sha256=hashlib.sha256(raw).hexdigest()
  with self.assertRaises(ValueError):sdk.load_cache_config(args,ROOT,"c"*40)
 def test_source_lock_and_controller_are_bound(self):
  for key in ("extensions/src/mcp-app/pnpm-lock.yaml","extensions/qa/_sdk_cache.py"):
   before=self.source[key];self.source[key]=b"changed"
   with self.assertRaises(AssertionError):self.config()
   self.source[key]=before
 def test_valid_cache_and_mount_bindings(self):
  ns,config=self.remote()
  self.assertEqual(ns["_SDK_CACHE_BEFORE"],sdk.cache_identity(config))
  facts={"Name":"/tadazz-qa-source-contract","Image":self.manifest["qaImage"],"Mounts":[{"Destination":"/tmp/phase3-999ed90c/deps","Type":"bind","Source":str(self.cache),"RW":False},{"Destination":"/evidence","Type":"bind","Source":str(self.base/"evidence"),"RW":True}]}
  ns["sdk_cache_container"](facts)
  facts["Mounts"][0]["RW"]=True
  with self.assertRaises(AssertionError):ns["sdk_cache_container"](facts)
 def test_changed_file_fails(self):
  config=self.config();(self.cache/"package.json").write_text("changed")
  with self.assertRaises(AssertionError):self.remote(config)
 def test_changed_or_escaping_actual_link_fails(self):
  config=self.config();p=self.cache/"node_modules/safe-link";p.unlink();p.symlink_to("/etc/passwd")
  with self.assertRaises(AssertionError):self.remote(config)
 def test_shared_hardlink_fails(self):
  outside=self.base/"shared";outside.write_bytes(b"shared");os.link(outside,self.cache/"shared")
  self.rehash()
  with self.assertRaises(AssertionError):self.remote()
 def test_actual_sdk_version_fails_even_with_matching_file_hash(self):
  (self.cache/"node_modules/@modelcontextprotocol/server/package.json").write_text('{"version":"3.0.0"}')
  self.rehash()
  with self.assertRaises(AssertionError):self.remote()
 def test_wrong_image_identity_or_platform_fails(self):
  valid={"Id":self.manifest["qaImage"],"Os":"linux","Architecture":"arm64"}
  for key,value in (("Id","sha256:"+"d"*64),("Os","windows"),("Architecture","amd64")):
   bad=dict(valid);bad[key]=value
   with self.assertRaises(AssertionError):self.remote(image=bad)
 def test_source_and_receipts_cannot_downgrade_or_change_cache(self):
  config=self.config();identity=sdk.cache_identity(config)
  sdk.check_source_cache(config,{"sdkCache":identity})
  with self.assertRaises(AssertionError):sdk.check_source_cache(None,{"sdkCache":identity})
  with self.assertRaises(AssertionError):sdk.check_source_cache(config,{})
  sdk.check_cache_receipt(config,{"sdkCache":identity,"sdkCacheHashesVerifiedBeforeAfter":True})
  for receipt in ({},{"sdkCache":identity,"sdkCacheHashesVerifiedBeforeAfter":False},{"sdkCache":{},"sdkCacheHashesVerifiedBeforeAfter":True}):
   with self.assertRaises(AssertionError):sdk.check_cache_receipt(config,receipt)

 def test_legacy_explicit_cache_route_is_preserved(self):
  config=self.config()
  self.assertEqual(config["qaContainer"],"tadazz-phase2-20261116")
  self.assertEqual(config["evidenceRoot"],"/home/ubuntu/tadazz-phase2-20261116/evidence")
 def test_new_route_is_explicit_and_forwarded(self):
  args=self.args();args.qa_container="tadazz-qa-source-contract";args.qa_evidence_root="/home/ubuntu/tadazz-qa-source-contract/evidence"
  with patch.object(sdk.subprocess,"check_output",side_effect=self.git):
   config=sdk.load_cache_config(args,ROOT,"c"*40)
  self.assertEqual(config["qaContainer"],args.qa_container)
  self.assertEqual(config["evidenceRoot"],args.qa_evidence_root)
  forwarded=sdk.cache_forward_arguments(args)
  self.assertIn("--qa-container",forwarded);self.assertIn(args.qa_evidence_root,forwarded)
 def test_partial_or_unbound_route_fails(self):
  args=self.args();args.qa_container="tadazz-qa-source-contract";args.qa_evidence_root=None
  with self.assertRaises(ValueError):sdk.load_cache_config(args,ROOT,"c"*40)
  args.sdk_cache_manifest=None;args.sdk_cache_sha256=None;args.sdk_cache_path=None
  with self.assertRaises(ValueError):sdk.load_cache_config(args,ROOT,"c"*40)
 def test_production_name_and_unrelated_evidence_root_fail(self):
  for name,path in [("tadazz","/home/ubuntu/tadazz/evidence"),("tadazz-qa-source-contract","/var/lib/customer"),("tadazz-qa-source-contract","/home/ubuntu/tadazz-qa-source-contract/../evidence")]:
   args=self.args();args.qa_container=name;args.qa_evidence_root=path
   with self.assertRaises(ValueError):sdk.load_cache_config(args,ROOT,"c"*40)
 def test_oversized_cache_file_fails_before_read(self):
  config=self.config()
  path=self.cache/"oversized"
  with path.open("xb") as f:f.truncate(129*1024**2)
  with self.assertRaises(AssertionError):self.remote(config)

if __name__=="__main__":
 unittest.main()
