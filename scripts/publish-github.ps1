param([string]$Repo='GabrielArcanjo777/ControlDeck')
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
gh auth status
if (-not (Test-Path .git)) { git init; git branch -M main }
git add .
if (-not (git diff --cached --quiet)) { git commit -m 'ControlDeck v3.2 hardened' }
$exists = $true
try { gh repo view $Repo --json nameWithOwner *> $null } catch { $exists = $false }
if (-not $exists) {
  gh repo create $Repo --private --description 'Fast, observable, fail-closed local browser and Windows desktop automation runtime' --source . --remote origin --push
} else {
  if (-not (git remote get-url origin 2>$null)) { git remote add origin "https://github.com/$Repo.git" }
  git push -u origin main
}
Write-Host "[ControlDeck] Published: https://github.com/$Repo"
