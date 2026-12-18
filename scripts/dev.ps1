# Starts everything for local dev:
#   docker (mongo + redis) -> python venv + deps -> npm deps -> api, web, mcp in the background
# Process ids are saved in .run\ so stop.ps1 can kill them later. Logs go to .logs\
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

# 1. find docker and make sure the engine is actually up
$dockerCommand = Get-Command docker -ErrorAction SilentlyContinue
if (-not $dockerCommand) {
    $candidate = "C:\Program Files\Docker\Docker\resources\bin\docker.exe"
    if (Test-Path $candidate) { $dockerPath = $candidate }
} else {
    $dockerPath = $dockerCommand.Source
}
if (-not $dockerPath) { throw "Docker CLI is missing. Install/start Docker Desktop, then rerun this script." }

$desktop = "C:\Program Files\Docker\Docker\Docker Desktop.exe"
if (-not (Get-Process -Name "Docker Desktop" -ErrorAction SilentlyContinue) -and (Test-Path $desktop)) {
    Start-Process -FilePath $desktop -WindowStyle Hidden
}
$dockerReady = $false
for ($i = 0; $i -lt 60; $i++) {
    & $dockerPath info *> $null
    if ($LASTEXITCODE -eq 0) { $dockerReady = $true; break }
    Start-Sleep -Seconds 2
}
if (-not $dockerReady) { throw "Docker Desktop did not become ready. Start it manually and rerun .\scripts\dev.ps1." }

# 2. first run setup: .env, venv, python + node packages
if (-not (Test-Path ".env")) { Copy-Item ".env.example" ".env" }
if (-not (Test-Path "backend\.venv\Scripts\python.exe")) { python -m venv backend\.venv }
$python = (Resolve-Path "backend\.venv\Scripts\python.exe").Path
& $python -m pip install --disable-pip-version-check -r backend\requirements.txt
if (-not (Test-Path "frontend\node_modules\next")) {
    Push-Location frontend
    try { npm install } finally { Pop-Location }
}

# 3. databases
& $dockerPath compose up -d --wait mongo redis
if ($LASTEXITCODE -ne 0) { throw "MongoDB/Redis containers failed to start. Check Docker Desktop and ports 27018/6380." }

# 4. start api (8000), web (3000) and mcp (8001) hidden in the background
foreach ($port in @(3000, 8000, 8001)) {
    if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) {
        throw "Port $port is already in use. Stop its process, then rerun .\scripts\dev.ps1."
    }
}

New-Item -ItemType Directory -Force ".logs", ".run" | Out-Null
Start-Process -WindowStyle Hidden -FilePath $python `
    -ArgumentList @("-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000", "--env-file", "..\.env") `
    -WorkingDirectory (Join-Path $root "backend") `
    -RedirectStandardOutput (Join-Path $root ".logs\api.out.log") `
    -RedirectStandardError (Join-Path $root ".logs\api.err.log")
$node = (Get-Command node.exe).Source
$nextBin = Join-Path $root "frontend\node_modules\next\dist\bin\next"
$webArguments = '"{0}" dev --hostname 127.0.0.1' -f $nextBin
Start-Process -WindowStyle Hidden -FilePath $node `
    -ArgumentList $webArguments `
    -WorkingDirectory (Join-Path $root "frontend") `
    -RedirectStandardOutput (Join-Path $root ".logs\web.out.log") `
    -RedirectStandardError (Join-Path $root ".logs\web.err.log")
Start-Process -WindowStyle Hidden -FilePath $python `
    -ArgumentList @("-m", "app.mcp_server") `
    -WorkingDirectory (Join-Path $root "backend") `
    -RedirectStandardOutput (Join-Path $root ".logs\mcp.out.log") `
    -RedirectStandardError (Join-Path $root ".logs\mcp.err.log")
# 5. wait for each port to open and remember the pid that owns it
$ports = @{ api = 8000; web = 3000; mcp = 8001 }
foreach ($name in $ports.Keys) {
    $listener = $null
    for ($i = 0; $i -lt 30; $i++) {
        $listener = Get-NetTCPConnection -State Listen -LocalPort $ports[$name] -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($listener) { break }
        Start-Sleep -Seconds 1
    }
    if (-not $listener) { throw "$name did not start on port $($ports[$name]). Check .logs\$name.err.log." }
    Set-Content ".run\$name.pid" $listener.OwningProcess
}

Write-Host "API:       http://localhost:8000/docs"
Write-Host "Frontend:  http://localhost:3000"
Write-Host "MCP:       http://localhost:8001/mcp"
Write-Host "MongoDB:   mongodb://localhost:27018"
Write-Host "Redis:     redis://localhost:6380/0"
Write-Host "Logs:      .logs\"
if ((Get-Content ".env" | Where-Object { $_ -match '^AI_GATEWAY_API_KEY=\S+' }).Count -eq 0) {
    Write-Warning "Set AI_GATEWAY_API_KEY in .env before processing media or asking questions."
}
