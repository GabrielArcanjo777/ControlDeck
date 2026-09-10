"""Read-only Windows smoke test for ControlDeck's safe-monitor discovery."""
import sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'src'))
import desktop_bridge as d

ms=d.monitors()
assert ms, 'No monitors detected'
safe=d.safe_monitor()
obs=d.observe_windows()
assert obs['observationId']
assert obs['safeMonitor']['index']==safe['index']
for w in obs['windows']:
    if w['safe']:
        assert d.rect_inside(w['rect'],safe)
print({'ok':True,'monitors':ms,'safeMonitor':safe,'windowsObserved':len(obs['windows'])})
