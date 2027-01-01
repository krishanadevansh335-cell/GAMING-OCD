param(
    [switch]$VerifyBundles,
    [string]$Tag = ''
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    $desktop = Get-Content 'apps/desktop/package.json' -Raw | ConvertFrom-Json
    $tauri = Get-Content 'apps/desktop/src-tauri/tauri.conf.json' -Raw | ConvertFrom-Json
    $workspace = Get-Content 'package.json' -Raw | ConvertFrom-Json
    $metadataJson = cargo metadata --no-deps --format-version 1
    if ($LASTEXITCODE -ne 0) { throw 'cargo metadata failed.' }
    $metadata = $metadataJson | ConvertFrom-Json
    $package = @($metadata.packages | Where-Object { $_.name -eq 'gaming-ocd-desktop' })
    if ($package.Count -ne 1) { throw 'Could not identify the desktop Rust package.' }
    $version = $package[0].version
    if ($version -ne $desktop.version -or $version -ne $tauri.version -or $version -ne $workspace.version) {
        throw "Version mismatch. Rust=$version, desktop=$($desktop.version), Tauri=$($tauri.version), workspace=$($workspace.version)."
    }
    if ($Tag -and $Tag -ne "v$version") { throw "Tag $Tag does not match v$version." }

    $binaryDir = 'apps/desktop/src-tauri/binaries'
    $presentMon = Join-Path $binaryDir 'PresentMon-x86_64-pc-windows-msvc.exe'
    $expectedHash = '809C339627136CB618B1C702A330045614D90BED42A9A4C74F0D817D8142845A'
    if ((Get-FileHash $presentMon -Algorithm SHA256).Hash -ne $expectedHash) { throw 'PresentMon SHA-256 mismatch.' }
    foreach ($license in @('PresentMon-LICENSE.txt', 'PresentMon-THIRD_PARTY.txt', 'PresentMon-NOTICE.txt')) {
        $file = Get-Item (Join-Path $binaryDir $license)
        if ($file.Length -eq 0) { throw "Empty license file: $license" }
    }
    $signature = Get-AuthenticodeSignature $presentMon
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'Intel Corporation') {
        throw 'PresentMon must have a valid Intel Authenticode signature.'
    }
    Write-Host "Release preflight passed for $version."

    if ($VerifyBundles) {
        $bundle = Join-Path $metadata.target_directory 'release/bundle'
        $prefix = "$($tauri.productName)_${version}_"
        $msi = @(Get-ChildItem (Join-Path $bundle 'msi') -Filter '*.msi' -File | Where-Object { $_.Name.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) })
        $nsis = @(Get-ChildItem (Join-Path $bundle 'nsis') -Filter '*-setup.exe' -File | Where-Object { $_.Name.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) })
        if ($msi.Count -ne 1 -or $nsis.Count -ne 1) { throw 'Expected exactly one MSI and one NSIS installer for the current product and version.' }
        $files = @($msi[0], $nsis[0])
        $hashLines = foreach ($file in $files) {
            if ($file.Length -eq 0 -or $file.Name -notlike "*$version*") { throw "Invalid installer: $($file.Name)" }
            $status = (Get-AuthenticodeSignature $file.FullName).Status
            Write-Host "$($file.Name): Authenticode $status"
            "$( (Get-FileHash $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant() )  $($file.Name)"
        }
        $hashLines | Set-Content (Join-Path $bundle 'SHA256SUMS.txt') -Encoding ascii
        Write-Host "Installer checksums written to $bundle/SHA256SUMS.txt."
    }
} finally {
    Pop-Location
}
