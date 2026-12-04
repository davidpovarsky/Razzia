from pathlib import Path
import json,subprocess,time,hashlib
r=Path("/mnt/development/projects/tadazz-player-vote-scope-20261204")
o=r/".wave-player-vote-evidence"
checks={}
commands={
 "focused-tests": ["node","extensions/node_modules/vitest/vitest.mjs","run","--config","vitest.config.ts","--maxWorkers","2","packages/common/src/validators/player-answer-scope.test.ts","packages/web/src/features/game/components/player-answer-channel.test.ts","packages/web/src/features/game/components/player-answer-transport.test.ts","packages/socket/src/services/game/player-answer-scope.test.ts","packages/socket/src/services/game/theme-vote-completion.test.ts","packages/socket/src/services/game/game.test.ts","packages/socket/src/handlers/end-answer-timer.test.ts"],
 "web-types": ["node","node_modules/typescript/bin/tsc","-p","packages/web/tsconfig.app.json","--noEmit"],
 "socket-types": ["node","node_modules/typescript/bin/tsc","-p","packages/socket/tsconfig.json","--noEmit"],
 "authored-lint": ["node_modules/.bin/oxlint","packages/common/src/validators/socket.ts","packages/common/src/validators/player-answer-scope.test.ts","packages/socket/src/handlers/game.ts","packages/socket/src/services/game/index.ts","packages/socket/src/services/game/player-answer-scope.test.ts","packages/web/src/features/game/components/states/Answers.tsx","packages/web/src/features/game/components/tadazz-show/TadazzShowView.tsx","packages/web/src/features/game/components/player-answer-channel.ts","packages/web/src/features/game/components/player-answer-transport.ts","packages/web/src/features/game/components/player-answer-channel.test.ts","packages/web/src/features/game/components/player-answer-transport.test.ts","packages/web/src/features/game/components/use-player-answer.ts","packages/web/src/features/game/components/player-answer-provider.tsx","packages/web/src/features/game/components/GameWrapper.tsx"],
 "diff-check": ["git","diff","--check"]
}
authored=commands["authored-lint"][1:]
def source_hashes():
 return {name:hashlib.sha256((r/name).read_bytes()).hexdigest() for name in authored}
initial=source_hashes()
(o/"source-start.json").write_text(json.dumps(initial,indent=2))
for name,cmd in commands.items():
 started=time.monotonic()
 with (o/(name+".log")).open("w") as log:
  p=subprocess.run(cmd,cwd=r,stdout=log,stderr=subprocess.STDOUT,timeout=180)
 checks[name]={"exit":p.returncode,"seconds":round(time.monotonic()-started,2),"command":cmd}
 (o/"checks.json").write_text(json.dumps(checks,indent=2))
final=source_hashes()
(o/"source-end.json").write_text(json.dumps(final,indent=2))
checks["source-stability"]={"exit":0 if initial==final else 1,"files":len(initial)}
(o/"checks.json").write_text(json.dumps(checks,indent=2))
print(json.dumps(checks))
raise SystemExit(0 if all(x["exit"]==0 for x in checks.values()) else 1)
