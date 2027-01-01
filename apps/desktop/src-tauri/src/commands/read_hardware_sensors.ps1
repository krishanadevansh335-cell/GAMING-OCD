$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
try {
    $hardware = @(Get-CimInstance -Namespace 'root/LibreHardwareMonitor' -ClassName Hardware -OperationTimeoutSec 4)
    $names = @{}
    foreach ($item in $hardware) { $names[[string]$item.Identifier] = [string]$item.Name }
    $sensors = @(Get-CimInstance -Namespace 'root/LibreHardwareMonitor' -ClassName Sensor -OperationTimeoutSec 4 |
        Select-Object -First 256 | ForEach-Object {
            [PSCustomObject]@{
                id = [string]$_.Identifier
                parent = [string]$_.Parent
                hardware = [string]$names[[string]$_.Parent]
                name = [string]$_.Name
                kind = [string]$_.SensorType
                value = $_.Value
            }
        })
    ConvertTo-Json -InputObject $sensors -Compress -Depth 3
} catch { exit 1 }
