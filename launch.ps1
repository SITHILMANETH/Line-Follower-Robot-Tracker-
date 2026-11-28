$ErrorActionPreference = 'Stop'
$workspace = $PSScriptRoot
Set-Location -LiteralPath $workspace
$port = 8765
$url = "http://localhost:$port"
Write-Host "Starting Line Follower Vision Tracker at $url"
Write-Host 'Keep this window open while using the tracker. Press Ctrl+C to stop.'
Start-Process $url
python -m http.server $port --bind 127.0.0.1

