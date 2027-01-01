param([Parameter(Mandatory = $true)][string]$Tag)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    if ([string]::IsNullOrWhiteSpace($env:ONYX_UPDATER_PUBLIC_KEY)) { throw 'Missing updater public key.' }
    $metadata = cargo metadata --no-deps --format-version 1 | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0) { throw 'Could not locate the Cargo target directory.' }
    $bundles = @(Get-ChildItem (Join-Path $metadata.target_directory 'release/bundle/nsis') -Filter '*-setup.exe' -File)
    if ($bundles.Count -ne 1) { throw 'Expected exactly one NSIS updater installer.' }
    $installer = $bundles[0].FullName
    $signature = "$installer.sig"
    if (!(Test-Path -LiteralPath $signature)) { throw 'Updater signature is missing.' }
    $version = $Tag -replace '^v', ''
    & cargo run --locked -p onyx-updater-verifier -- $installer $signature $version
    if ($LASTEXITCODE -ne 0) { throw 'Installer signature verification failed.' }

    # Read the draft manifest from the release repository and compare it to the verified installer.
    $scratch = Join-Path $root ('tmp/updater-manifest-' + [guid]::NewGuid().ToString())
    New-Item -ItemType Directory -Path $scratch -Force | Out-Null
    try {
        & gh release download $Tag --repo krishanadevansh335-cell/GAMING-OCD-Releases --pattern latest.json --dir $scratch
        if ($LASTEXITCODE -ne 0) { throw 'Could not download the draft updater manifest.' }
        $manifest = Get-Content (Join-Path $scratch 'latest.json') -Raw | ConvertFrom-Json
        $platform = $manifest.platforms.'windows-x86_64'
        if (!$platform) { $platform = $manifest.platforms.'windows-x86_64-nsis' }
        if (($manifest.version -replace '^v', '') -ne $version -or !$platform) { throw 'Invalid manifest version or Windows target.' }
        if ($platform.signature -ne (Get-Content $signature -Raw).Trim()) { throw 'Manifest signature differs from the verified installer.' }
        # Tauri Action may use the GitHub API asset URL or the browser download URL.
        $releaseJson = & gh api "repos/krishanadevansh335-cell/GAMING-OCD-Releases/releases/tags/$Tag"
        if ($LASTEXITCODE -ne 0) { throw 'Could not inspect the draft release.' }
        $release = ($releaseJson -join "`n") | ConvertFrom-Json
        if (!$release.draft) { throw 'Expected a draft release.' }
        $assets = @($release.assets | Where-Object { $_.url -eq $platform.url -or $_.browser_download_url -eq $platform.url })
        if ($assets.Count -ne 1) { throw 'Manifest URL does not reference an asset of this draft release.' }
        $assetName = $assets[0].name
        if ($assetName -notmatch '^[a-zA-Z0-9 ._()-]+\.exe$') { throw 'Invalid installer asset name.' }
        & gh release download $Tag --repo krishanadevansh335-cell/GAMING-OCD-Releases --pattern $assetName --dir $scratch
        if ($LASTEXITCODE -ne 0) { throw 'Could not download the draft installer.' }
        $downloaded = Join-Path $scratch $assetName
        if ((Get-FileHash -LiteralPath $downloaded -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash) {
            throw 'Uploaded installer differs from the verified local installer.'
        }
        Write-Host 'Draft updater manifest and installer verified.'
    } finally {
        foreach ($file in Get-ChildItem -LiteralPath $scratch -File) { Remove-Item -LiteralPath $file.FullName -Force }
        Remove-Item -LiteralPath $scratch -Force -ErrorAction SilentlyContinue
    }
} finally {
    Pop-Location
}
