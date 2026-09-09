# ControlDeck

ControlDeck is a local browser + Windows desktop automation runtime designed for **speed, observability and fail-closed targeting**.

It was created after repeated reliability and latency problems with browser-control connectors and browser plugins during real automation workflows, including unstable Browser Connector sessions that made simple actions unnecessarily slow and fragile.


## Why ControlDeck exists

ControlDeck started from frustration with existing browser-control tooling during real workflows. Browser connectors that should have made navigation easier often became the bottleneck: repeated reconnects, multi-second round trips, fragile browser sessions and too much screenshot/script overhead for simple actions. The Opera Browser Connector was a particularly clear example during development: the browser could report a successful connection while automation calls still failed or stalled.

Instead of adding another browser extension on top of that stack, ControlDeck uses a persistent local runtime with direct Playwright DOM access and Windows UI Automation. The objective is simple: **faster feedback, deterministic targeting, visible execution and fewer moving parts**.

## v3.1 precision model

- ambiguous target -> reject;
- missing target -> reject;
- DOM writes require refs from the current observation;
- refs use exact ElementHandles and are fingerprint-checked before acting;
- detached/replaced elements -> reject;
- popup never steals active tab automatically;
- tabs use stable random IDs;
- coordinate click requires a fresh screenshot ID, unchanged DOM revision/scroll, confirmation and change-based validation;
- arbitrary JavaScript eval -> disabled;
- keyboard write requires an explicit target ref;
- important clicks require explicit confirmation + change-based post-action validation;
- desktop windows/controls use refs and are revalidated at action time;
- desktop focus/click/fill/move outside the rightmost monitor -> reject;
- API is localhost-only with a random session token;
- action queue serializes work to prevent two automations from fighting over the same UI.

## Safe browser flow

```text
observe -> choose ref -> verify observation -> recheck exact element -> act -> validate change
```

ControlDeck deliberately avoids `find something similar -> first() -> click` behavior.

## Install on the target Windows PC

```powershell
npm install
py -3.11 -m pip install -r requirements-windows.txt
npm test
npm run test:browser-smoke
py -3.11 tests\windows_desktop_smoke.py
npm start
```

The desktop smoke test is read-only: it discovers monitors/windows and verifies the rightmost safe-monitor policy without clicking anything.

## Status

The cloud audit covers all core source files, syntax, adversarial targeting logic, queue behavior and static desktop guards. The cloud execution environment blocks Chromium navigation (`ERR_BLOCKED_BY_ADMINISTRATOR`), so the included browser smoke test must be rerun on the target PC. Windows UI Automation likewise requires the target Windows machine for runtime verification.
