$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
Write-Host '[ControlDeck] Checking runtime...'
node --version
npm --version
py -3.11 --version
Write-Host '[ControlDeck] Installing Node dependencies...'
npm ci
Write-Host '[ControlDeck] Installing Windows bridge dependencies...'
py -3.11 -m pip install -r requirements-windows.txt
Write-Host '[ControlDeck] Running unit/security tests...'
npm test
Write-Host '[ControlDeck] Running browser smoke test...'
npm run test:browser-smoke
Write-Host '[ControlDeck] Running read-only desktop smoke test...'
py -3.11 tests\windows_desktop_smoke.py
Write-Host '[ControlDeck] Installation verified.'
