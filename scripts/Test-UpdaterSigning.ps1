$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$scratch = Join-Path $root ('tmp/updater-test-' + [guid]::NewGuid().ToString())
$key = Join-Path $scratch 'test.key'
$artifact = Join-Path $scratch 'artifact.bin'
$previousKey = $env:TAURI_SIGNING_PRIVATE_KEY
$previousPassword = $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD
$previousPublicKey = $env:ONYX_UPDATER_PUBLIC_KEY
$previousReleaseToken = $env:GCC_RELEASES_TOKEN
$configPath = Join-Path $scratch 'release-config.json'
New-Item -ItemType Directory -Path $scratch -Force | Out-Null
Push-Location $root
try {
    # These disposable keys are used only for this local test.
    & pnpm --filter desktop exec tauri signer generate --ci --write-keys $key *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Could not generate temporary test keys.' }
    $env:TAURI_SIGNING_PRIVATE_KEY = (Get-Content $key -Raw).Trim()
    $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ''
    $env:ONYX_UPDATER_PUBLIC_KEY = (Get-Content "$key.pub" -Raw).Trim()
    $env:GCC_RELEASES_TOKEN = 'local-test-only'
    function gh { $global:LASTEXITCODE = 0; '{"draft":true}' }
    $version = (Get-Content 'apps/desktop/package.json' -Raw | ConvertFrom-Json).version
    & (Join-Path $PSScriptRoot 'Prepare-UpdaterRelease.ps1') -Tag "v$version" -ConfigPath $configPath
    $config = Get-Content $configPath -Raw | ConvertFrom-Json
    if (!$config.bundle.createUpdaterArtifacts -or $config.plugins.updater.pubkey -ne $env:ONYX_UPDATER_PUBLIC_KEY) {
        throw 'Release preflight did not generate the expected public configuration.'
    }
    [IO.File]::WriteAllText($artifact, 'Test update package')
    & pnpm --filter desktop exec tauri signer sign --app-version 1.2.3 $artifact
    if ($LASTEXITCODE -ne 0) { throw 'Could not sign test artifact.' }
    & cargo run --locked -p onyx-updater-verifier -- $artifact "$artifact.sig" 1.2.3
    if ($LASTEXITCODE -ne 0) { throw 'Valid test signature was rejected.' }
    & cargo run --locked -p onyx-updater-verifier -- $artifact "$artifact.sig" 9.9.9
    if ($LASTEXITCODE -eq 0) { throw 'Mismatched version was accepted.' }
    [IO.File]::WriteAllText($artifact, 'Modified update package')
    & cargo run --locked -p onyx-updater-verifier -- $artifact "$artifact.sig" 1.2.3
    if ($LASTEXITCODE -eq 0) { throw 'Modified artifact was accepted.' }
    Write-Host 'Valid signature accepted; altered version and artifact rejected.'
} finally {
    $env:TAURI_SIGNING_PRIVATE_KEY = $previousKey
    $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = $previousPassword
    $env:ONYX_UPDATER_PUBLIC_KEY = $previousPublicKey
    $env:GCC_RELEASES_TOKEN = $previousReleaseToken
    Pop-Location
    foreach ($path in @($key, "$key.pub", $artifact, "$artifact.sig", $configPath)) {
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
    }
    Remove-Item -LiteralPath $scratch -Force -ErrorAction SilentlyContinue
}
