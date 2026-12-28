param(
    [string]$LiveKitServer,
    [ValidateRange(2, 3)]
    [int]$Instances = 2
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$desktop = Join-Path $repo 'apps/desktop'
$tokenService = Join-Path $repo 'services/voice-token'
$desktopExe = Join-Path $repo 'target/debug/gaming-ocd-desktop.exe'
$nodeExe = (Get-Command node.exe).Source
$serverRunning = Get-NetTCPConnection -LocalPort 7880 -State Listen -ErrorAction SilentlyContinue
if (!$serverRunning -and !$LiveKitServer) {
    throw 'LiveKit is not listening on port 7880. Start it in dev mode or pass -LiveKitServer with the path to its executable.'
}

foreach ($port in 8797, 5179) {
    if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
        throw "Port $port is occupied. Stop the old local test service before launching this test."
    }
}
$previousConfig = $env:TAURI_CONFIG
Push-Location $repo
try {
    $env:TAURI_CONFIG = '{"build":{"devUrl":"http://localhost:5179"}}'
    cargo build --offline -p gaming-ocd-desktop
    if ($LASTEXITCODE -ne 0) { throw 'Could not build the NEEL test app.' }
} finally {
    $env:TAURI_CONFIG = $previousConfig
    Pop-Location
}

$env:GCC_SCREEN_SHARE_AUDIO_POC = '1'
$env:VITE_SCREEN_SHARE_AUDIO_POC = '1'
$env:VITE_VOICE_TOKEN_URL = 'http://127.0.0.1:8797/token'
$env:TOKEN_SERVICE_PORT = '8797'
$env:LIVEKIT_URL = 'ws://127.0.0.1:7880'
# Credentials for LiveKit's loopback development mode.
$env:LIVEKIT_API_KEY = 'devkey'
$env:LIVEKIT_API_SECRET = 'secret'

$processes = @()
try {
    if (!$serverRunning) {
        $serverExe = (Resolve-Path -LiteralPath $LiveKitServer).Path
        $processes += Start-Process -FilePath $serverExe -ArgumentList '--dev' -PassThru -WindowStyle Hidden
    }
    $processes += Start-Process -FilePath $nodeExe -WorkingDirectory $tokenService -ArgumentList 'src/server.js' -PassThru -WindowStyle Hidden
    $processes += Start-Process -FilePath $nodeExe -WorkingDirectory $desktop -ArgumentList 'node_modules/vite/bin/vite.js', '--port', '5179', '--strictPort' -PassThru -WindowStyle Hidden

    $deadline = (Get-Date).AddSeconds(20)
    do {
        if ($processes | Where-Object HasExited) { throw 'A local test service exited during startup.' }
        $readyPorts = Get-NetTCPConnection -State Listen -LocalPort 7880, 8797, 5179 -ErrorAction SilentlyContinue
        if (@($readyPorts.LocalPort | Sort-Object -Unique).Count -eq 3) { break }
        Start-Sleep -Milliseconds 250
    } while ((Get-Date) -lt $deadline)
    if (@($readyPorts.LocalPort | Sort-Object -Unique).Count -ne 3) { throw 'Local test services did not start.' }

    $credentials = Invoke-RestMethod -Uri $env:VITE_VOICE_TOKEN_URL -Method Post -ContentType 'application/json' -Body '{"roomName":"voice-duo","participantName":"NEEL launcher check"}'
    if ($credentials.screenShareAudioPoc -cne 'NEEL' -or $credentials.serverUrl -cne $env:LIVEKIT_URL) {
        throw 'The token endpoint did not identify itself as the NEEL audio PoC service.'
    }
    $presence = Invoke-RestMethod -Uri 'http://127.0.0.1:8797/rooms'
    if (!$presence.rooms) { throw 'NEEL token service could not reach the local LiveKit room API.' }
    Write-Host 'Verified NEEL local token service at 127.0.0.1:8797 and its LiveKit room API connection.'

    $profileRoot = Join-Path $repo ("target/webview2-audio-poc/" + [Guid]::NewGuid())
    $roles = @('sender', 'viewer')
    if ($Instances -eq 3) { $roles += 'second-viewer' }
    $apps = foreach ($role in $roles) {
        $env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $profileRoot $role
        Start-Process -FilePath $desktopExe -WorkingDirectory $repo -PassThru
    }
    $apps | Wait-Process
} finally {
    foreach ($process in $processes) {
        if (!$process.HasExited) { Stop-Process -InputObject $process -ErrorAction SilentlyContinue }
    }
}
