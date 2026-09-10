$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
Write-Host '[ControlDeck] Starting localhost control plane on 127.0.0.1...'
npm start
