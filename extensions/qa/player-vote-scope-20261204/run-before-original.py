import os,runpy
os.environ["TADAZZ_QA_BASELINE"]="1"
os.environ["TADAZZ_QA_THEME"]="razzia-original"
runpy.run_path("/mnt/development/projects/tadazz-player-vote-scope-20261204/extensions/qa/player-vote-scope-20261204/run-live-flow.py",run_name="__main__")
