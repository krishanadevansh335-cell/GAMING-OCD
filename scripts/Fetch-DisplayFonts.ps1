$ErrorActionPreference = 'Stop'
$revision = 'ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9'
$root = Split-Path -Parent $PSScriptRoot
$destination = Join-Path $root 'apps/desktop/src/assets/fonts'
$headers = @{ 'User-Agent' = 'GCC-font-bundle' }
$families = @('permanentmarker', 'orbitron', 'cinzel', 'rajdhani', 'rubikglitch', 'teko', 'quicksand', 'pressstart2p')
$manifest = @()

foreach ($family in $families) {
    $group = if ($family -eq 'permanentmarker') { 'apache' } else { 'ofl' }
    $licenseName = if ($group -eq 'apache') { 'LICENSE.txt' } else { 'OFL.txt' }
    $entries = Invoke-RestMethod -Headers $headers -Uri "https://api.github.com/repos/google/fonts/contents/$group/${family}?ref=$revision"
    $font = $entries | Where-Object { $_.name -like '*.ttf' -and $_.name -notlike '*Italic*' } |
        Sort-Object @{ Expression = { if ($_.name -match '\[wght\]|Regular\.ttf$') { 0 } else { 1 } } }, name | Select-Object -First 1
    $license = $entries | Where-Object { $_.name -eq $licenseName } | Select-Object -First 1
    if (!$font -or !$license) { throw "Missing font or license for $family." }
    $folder = Join-Path $destination $family
    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    $fontPath = Join-Path $folder 'display.ttf'
    $licensePath = Join-Path $folder $licenseName
    Invoke-WebRequest -UseBasicParsing -Uri $font.download_url -OutFile $fontPath
    Invoke-WebRequest -UseBasicParsing -Uri $license.download_url -OutFile $licensePath
    if ((Get-Content $licensePath -Raw) -notmatch 'SIL OPEN FONT LICENSE|Apache License') { throw "Unexpected license for $family." }
    $manifest += @{ family = $family; license = $licenseName; source = "https://github.com/google/fonts/tree/$revision/$group/$family"; sha256 = (Get-FileHash $fontPath -Algorithm SHA256).Hash.ToLowerInvariant() }
}
$manifest | ConvertTo-Json | Set-Content (Join-Path $destination 'manifest.json') -Encoding utf8
