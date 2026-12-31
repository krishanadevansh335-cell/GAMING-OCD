param([switch]$InstallPortablePostgres)

$ErrorActionPreference = 'Stop'
$workspace = Split-Path -Parent $PSScriptRoot
$state = Join-Path $env:LOCALAPPDATA 'Gaming-OCD\communication-dev'
$data = Join-Path $state 'postgres'
$secretFile = Join-Path $state 'database-password.dpapi'
$runtime = Join-Path $workspace 'tmp\gcc-postgres-runtime'
$installedRuntime = Join-Path $state 'runtime'
$packagePath = 'node_modules\@embedded-postgres\windows-x64\native\bin'
$bin = Join-Path $runtime $packagePath
if (!(Test-Path (Join-Path $bin 'initdb.exe'))) {
    $bin = Join-Path $installedRuntime $packagePath
}
if (!(Test-Path (Join-Path $bin 'initdb.exe'))) {
    if (!$InstallPortablePostgres) {
        throw 'Portable PostgreSQL is missing. Run with -InstallPortablePostgres to install the pinned development runtime.'
    }
    New-Item -ItemType Directory -Force -Path $installedRuntime | Out-Null
    & npm install --prefix $installedRuntime --no-save --package-lock=false '@embedded-postgres/windows-x64@16.16.0-beta.19'
    if ($LASTEXITCODE -ne 0) { throw 'Could not install portable PostgreSQL.' }
}
New-Item -ItemType Directory -Force -Path $state | Out-Null

if (!(Test-Path $secretFile)) {
    if (Test-Path (Join-Path $data 'PG_VERSION')) { throw 'Database exists but its password file is missing.' }
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $password = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
    ConvertTo-SecureString $password -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $secretFile
} else {
    $secure = (Get-Content -LiteralPath $secretFile -Raw).Trim() | ConvertTo-SecureString
    $password = [System.Net.NetworkCredential]::new('', $secure).Password
}
if (!(Test-Path (Join-Path $data 'PG_VERSION'))) {
    $pwFile = Join-Path $state ([Guid]::NewGuid().ToString() + '.pw')
    try {
        [System.IO.File]::WriteAllText($pwFile, $password, [System.Text.UTF8Encoding]::new($false))
        & (Join-Path $bin 'initdb.exe') -D $data -U gcc --encoding=UTF8 --auth-host=scram-sha-256 --auth-local=scram-sha-256 --pwfile=$pwFile | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL initialization failed.' }
    } finally {
        if (Test-Path -LiteralPath $pwFile) { Remove-Item -LiteralPath $pwFile }
    }
    'CREATE DATABASE gcc_communication;' | & (Join-Path $bin 'postgres.exe') --single -D $data postgres | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the communication database.' }
}

& (Join-Path $bin 'pg_ctl.exe') -D $data status *> $null
if ($LASTEXITCODE -ne 0) {
    & (Join-Path $bin 'pg_ctl.exe') -D $data -l (Join-Path $state 'postgres.log') -o '-h 127.0.0.1 -p 54329' -w start
    if ($LASTEXITCODE -ne 0) { throw 'Could not start local PostgreSQL on port 54329.' }
}
try {
    $health = Invoke-RestMethod 'http://127.0.0.1:47832/v1/health' -TimeoutSec 2
    if ($health.status -eq 'ok') { Write-Output 'Communication service is already running.'; return }
} catch { }

$previousUrl = $env:DATABASE_URL
$previousBind = $env:GCC_COMMUNICATION_BIND
try {
    $env:DATABASE_URL = "postgres://gcc:${password}@127.0.0.1:54329/gcc_communication"
    $env:GCC_COMMUNICATION_BIND = '127.0.0.1:47832'
    $cargo = (Get-Command cargo -ErrorAction Stop).Source
    $server = Start-Process -FilePath $cargo -ArgumentList @('run','-p','communication-server','--offline') -WorkingDirectory $workspace -WindowStyle Hidden -RedirectStandardOutput (Join-Path $state 'server.out.log') -RedirectStandardError (Join-Path $state 'server.err.log') -PassThru
} finally {
    $env:DATABASE_URL = $previousUrl
    $env:GCC_COMMUNICATION_BIND = $previousBind
}
for ($attempt = 0; $attempt -lt 180; $attempt++) {
    if ($server.HasExited) { throw "Communication server exited. See $state\server.err.log" }
    try {
        $health = Invoke-RestMethod 'http://127.0.0.1:47832/v1/health' -TimeoutSec 2
        if ($health.status -eq 'ok') { Write-Output 'Local communication service is ready.'; return }
    } catch { }
    Start-Sleep -Seconds 1
}
throw "Communication service did not become ready. See $state\server.err.log"
