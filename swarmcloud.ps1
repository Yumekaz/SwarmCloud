if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Error 'Install Node.js 22.20 or newer and reopen PowerShell.'
    exit 1
}
& node (Join-Path $PSScriptRoot 'backend/local.mjs') @args
exit $LASTEXITCODE
