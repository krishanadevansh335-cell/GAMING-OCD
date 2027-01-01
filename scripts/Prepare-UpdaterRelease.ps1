param(
    [Parameter(Mandatory = $true)][string]$Tag,
    [string]$ConfigPath = (Join-Path (Split-Path -Parent $PSScriptRoot) 'apps/desktop/src-tauri/updater.release.local.json')
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    foreach ($name in @('ONYX_UPDATER_PUBLIC_KEY', 'TAURI_SIGNING_PRIVATE_KEY', 'GCC_RELEASES_TOKEN')) {
        if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($name))) {
            throw "Missing release configuration: $name. Configure the protected release environment first."
        }
    }
    $version = (Get-Content 'apps/desktop/package.json' -Raw | ConvertFrom-Json).version
    if ($Tag -ne "v$version") { throw "Tag must match v$version." }
    $oldGhToken = $env:GH_TOKEN
    try {
        $env:GH_TOKEN = $env:GCC_RELEASES_TOKEN
        $response = & gh api "repos/krishanadevansh335-cell/GAMING-OCD-Releases/releases/tags/$Tag" 2>&1
        if ($LASTEXITCODE -eq 0) {
            $release = ($response -join "`n") | ConvertFrom-Json
            if (!$release.draft) { throw 'Refusing to modify an already published release.' }
        } elseif (($response -join "`n") -notmatch 'HTTP 404') {
            throw 'Could not verify the release target. Check the release token and repository access.'
        }
    } finally { $env:GH_TOKEN = $oldGhToken }
    $scratch = Join-Path $root 'tmp/updater-preflight'
    New-Item -ItemType Directory -Force -Path $scratch | Out-Null
    $challenge = Join-Path $scratch ([guid]::NewGuid().ToString() + '.txt')
    try {
        [IO.File]::WriteAllText($challenge, 'ONYX updater key verification')
        & pnpm --filter desktop exec tauri signer sign --app-version $version $challenge
        if ($LASTEXITCODE -ne 0) { throw 'Could not sign the verification challenge.' }
        & cargo run --locked -p onyx-updater-verifier -- $challenge "$challenge.sig" $version
        if ($LASTEXITCODE -ne 0) { throw 'Updater public and private keys do not match, or the signature is invalid.' }
        $config = @{ bundle = @{ createUpdaterArtifacts = $true }; plugins = @{ updater = @{ pubkey = $env:ONYX_UPDATER_PUBLIC_KEY.Trim() } } }
        [IO.File]::WriteAllText($ConfigPath, ($config | ConvertTo-Json -Depth 6))
    } finally {
        Remove-Item -LiteralPath $challenge, "$challenge.sig" -Force -ErrorAction SilentlyContinue
    }
} finally {
    Pop-Location
}
