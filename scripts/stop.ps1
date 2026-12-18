# Stops the api, web and mcp processes started by dev.ps1.
# We double check the command line first, so a reused pid never kills some random other program.
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
foreach ($name in @("api", "web", "mcp")) {
    $pidFile = ".run\$name.pid"
    if (Test-Path $pidFile) {
        $processId = [int](Get-Content $pidFile)
        $process = Get-CimInstance Win32_Process -Filter "ProcessId=$processId" -ErrorAction SilentlyContinue
        $expected = switch ($name) {
            "api" { "uvicorn app.main:app" }
            "web" { Join-Path $root "frontend" }
            "mcp" { "-m app.mcp_server" }
        }
        if ($process -and $process.CommandLine.IndexOf($expected, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
            Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue
        } else {
            Write-Warning "Skipped PID $processId for $name because it no longer matches the expected app process."
        }
        Remove-Item $pidFile -Force
    }
}
Write-Host "Stopped local API, frontend, and MCP server. MongoDB and Redis containers remain running."
