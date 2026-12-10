# DIAG (temporary): samples the machine once a second into the given file.
param([string]$Out)
$cpu = New-Object System.Diagnostics.PerformanceCounter("Processor", "% Processor Time", "_Total")
$mem = New-Object System.Diagnostics.PerformanceCounter("Memory", "Available MBytes")
$commit = New-Object System.Diagnostics.PerformanceCounter("Memory", "% Committed Bytes In Use")
$queue = New-Object System.Diagnostics.PerformanceCounter("PhysicalDisk", "Current Disk Queue Length", "_Total")
$idle = New-Object System.Diagnostics.PerformanceCounter("PhysicalDisk", "% Idle Time", "_Total")
$faults = New-Object System.Diagnostics.PerformanceCounter("Memory", "Pages/sec")
$null = $cpu.NextValue(); $null = $idle.NextValue(); $null = $faults.NextValue()
$last = @{}
while ($true) {
  Start-Sleep -Milliseconds 1000
  $now = Get-Date
  $procs = Get-Process
  $busy = @()
  $seen = @{}
  foreach ($p in $procs) {
    $t = $p.TotalProcessorTime.TotalSeconds
    $key = "$($p.Id)"
    $seen[$key] = $t
    $d = if ($last.ContainsKey($key)) { $t - $last[$key] } else { $t }
    if ($d -gt 0.15) { $busy += "{0}:{1}:{2:N2}:{3}" -f $p.ProcessName, $p.Id, $d, [int]($p.WorkingSet64 / 1MB) }
  }
  $last = $seen
  $ff = ($procs | Where-Object { $_.ProcessName -eq "firefox" }).Count
  $line = "{0} cpu={1:N0} avail={2} commit={3:N0} q={4} idle={5:N0} pages={6:N0} ff={7} | {8}" -f `
    $now.ToUniversalTime().ToString("HH:mm:ss.fff"), $cpu.NextValue(), $mem.NextValue(), $commit.NextValue(), `
    $queue.NextValue(), $idle.NextValue(), $faults.NextValue(), $ff, ($busy -join " ")
  Add-Content -Path $Out -Value $line
}
