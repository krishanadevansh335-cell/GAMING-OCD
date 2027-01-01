$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$games = New-Object 'System.Collections.Generic.List[object]'
foreach ($package in (Get-AppxPackage -PackageTypeFilter Main)) {
    if ($package.IsFramework -or $package.IsResourcePackage -or -not $package.InstallLocation) { continue }
    $configPath = @(
        (Join-Path $package.InstallLocation 'MicrosoftGame.config'),
        (Join-Path $package.InstallLocation 'Content\MicrosoftGame.config')
    ) | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
    if (-not $configPath) { continue }
    $settings = New-Object System.Xml.XmlReaderSettings
    $settings.DtdProcessing = [System.Xml.DtdProcessing]::Prohibit
    $settings.XmlResolver = $null
    $reader = [System.Xml.XmlReader]::Create($configPath, $settings)
    try {
        $config = New-Object System.Xml.XmlDocument
        $config.XmlResolver = $null
        $config.Load($reader)
    } finally { $reader.Dispose() }
    $visuals = $config.SelectSingleNode("//*[local-name()='ShellVisuals']")
    if (-not $visuals) { continue }
    $title = $visuals.GetAttribute('DefaultDisplayName')
    if (-not $title -or $title.StartsWith('ms-resource:')) { $title = $package.Name }
    $manifest = Get-AppxPackageManifest -Package $package.PackageFullName
    $apps = @($manifest.SelectNodes("//*[local-name()='Applications']/*[local-name()='Application']"))
    $executables = @($config.SelectNodes("//*[local-name()='ExecutableList']/*[local-name()='Executable']") |
        ForEach-Object { [System.IO.Path]::GetFileName($_.GetAttribute('Name')) })
    $app = $apps | Where-Object {
        $executables -contains [System.IO.Path]::GetFileName($_.GetAttribute('Executable'))
    } | Select-Object -First 1
    if (-not $app -and $apps.Count -eq 1) { $app = $apps[0] }
    if (-not $app) { continue }
    $games.Add(@{
        title = $title
        aumid = $package.PackageFamilyName + '!' + $app.GetAttribute('Id')
        directory = $package.InstallLocation
    })
}
ConvertTo-Json -InputObject @($games.ToArray()) -Depth 4 -Compress
