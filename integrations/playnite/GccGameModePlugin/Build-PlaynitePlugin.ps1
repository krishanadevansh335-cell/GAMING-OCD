param(
    [string]$PlayniteInstallDir = $(if ($env:PLAYNITE_INSTALL_DIR) { $env:PLAYNITE_INSTALL_DIR } else { Join-Path $env:ProgramFiles 'Playnite' }),
    [string]$OutputDirectory = (Join-Path $PSScriptRoot 'artifacts')
)

$ErrorActionPreference = 'Stop'
$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
$sdkPath = Join-Path $PlayniteInstallDir 'Playnite.SDK.dll'
if (-not (Test-Path -LiteralPath $sdkPath -PathType Leaf)) {
    throw "Playnite.SDK.dll was not found at '$sdkPath'. Set PLAYNITE_INSTALL_DIR to your Playnite installation directory."
}

$msbuild = Get-Command msbuild.exe -ErrorAction SilentlyContinue
if (-not $msbuild) {
    throw 'MSBuild for .NET Framework 4.6.2 is required to build this Playnite plugin.'
}

Push-Location $repoRoot
try {
    cargo build --release -p gcc-gamemode-cli
    if ($LASTEXITCODE -ne 0) {
        throw "Cargo build failed with exit code $LASTEXITCODE."
    }

    & $msbuild.Source (Join-Path $PSScriptRoot 'GccGameModePlugin.csproj') /t:Build /p:Configuration=Release "/p:PlayniteInstallDir=$PlayniteInstallDir" /nologo
    if ($LASTEXITCODE -ne 0) {
        throw "MSBuild failed with exit code $LASTEXITCODE."
    }

    New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'bin\Release\GccGameModePlugin.dll') -Destination $OutputDirectory -Force
    Copy-Item -LiteralPath (Join-Path $repoRoot 'target\release\gcc-gamemode.exe') -Destination $OutputDirectory -Force
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'extension.yaml') -Destination $OutputDirectory -Force
    Write-Output "Plugin package created at $([System.IO.Path]::GetFullPath($OutputDirectory))"
}
finally {
    Pop-Location
}
