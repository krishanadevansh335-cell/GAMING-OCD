param(
    [int]$ProcessId = 0,
    [ValidateRange(2, 3600)][int]$Seconds = 30,
    [string]$Scenario = 'idle'
)

$ErrorActionPreference = 'Stop'
if ($ProcessId -eq 0) {
    $candidates = @(Get-Process -Name gaming-ocd-desktop -ErrorAction SilentlyContinue)
    if ($candidates.Count -ne 1) {
        throw 'Start exactly one ONYX instance or specify its process ID with -ProcessId.'
    }
    $ProcessId = $candidates[0].Id
}
$null = Get-Process -Id $ProcessId
$processes = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId)
$ids = @($ProcessId)
do {
    $children = @($processes | Where-Object {
        $ids -contains [int]$_.ParentProcessId -and $ids -notcontains [int]$_.ProcessId
    } | ForEach-Object { [int]$_.ProcessId })
    $ids += $children
} while ($children.Count -gt 0)

$initial = @(Get-Process -Id $ids -ErrorAction SilentlyContinue)
$initialCpu = @{}
foreach ($process in $initial) { $initialCpu[$process.Id] = $process.CPU }
$peakWorking = 0
$peakPrivate = 0
$peakThreads = 0
$timer = [System.Diagnostics.Stopwatch]::StartNew()
do {
    $sample = @(Get-Process -Id $ids -ErrorAction SilentlyContinue)
    if ($sample.Count -eq 0) { throw 'ONYX exited during the sample.' }
    $working = ($sample | Measure-Object WorkingSet64 -Sum).Sum
    $private = ($sample | Measure-Object PrivateMemorySize64 -Sum).Sum
    $threads = ($sample | ForEach-Object { $_.Threads.Count } | Measure-Object -Sum).Sum
    $peakWorking = [math]::Max([double]$peakWorking, [double]$working)
    $peakPrivate = [math]::Max([double]$peakPrivate, [double]$private)
    $peakThreads = [math]::Max([double]$peakThreads, [double]$threads)
    Start-Sleep -Milliseconds 1000
} while ($timer.Elapsed.TotalSeconds -lt $Seconds)
$last = @(Get-Process -Id $ids -ErrorAction SilentlyContinue)
$timer.Stop()
$cpu = 0.0
foreach ($process in $last) {
    if ($initialCpu.ContainsKey($process.Id)) { $cpu += [math]::Max(0, $process.CPU - $initialCpu[$process.Id]) }
}
[pscustomobject]@{
    scenario = $Scenario
    seconds = [math]::Round($timer.Elapsed.TotalSeconds, 2)
    initial_processes = $initial.Count
    final_processes = $last.Count
    peak_working_set_mib = [math]::Round($peakWorking / 1MB, 1)
    peak_private_mib = [math]::Round($peakPrivate / 1MB, 1)
    peak_threads = $peakThreads
    cpu_seconds = [math]::Round($cpu, 3)
    cpu_percent_one_core = [math]::Round(100 * $cpu / $timer.Elapsed.TotalSeconds, 2)
    note = 'Process tree sampled at start; shared working-set pages may be counted twice.'
} | ConvertTo-Json
