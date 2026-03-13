$ErrorActionPreference = 'Stop'

Set-Location -Path $PSScriptRoot

Write-Host 'Starting ProjectNick refresh...'

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw 'Node.js is not installed or not in PATH.'
}

if (-not (Test-Path '.\scrape_to_xlsx_drive.js')) {
  throw 'scrape_to_xlsx_drive.js not found in project root.'
}

node .\scrape_to_xlsx_drive.js
if ($LASTEXITCODE -ne 0) {
  throw "scrape_to_xlsx_drive.js failed with exit code $LASTEXITCODE"
}

Write-Host 'Done. Products.xlsx regenerated and synced to Google Drive.'
