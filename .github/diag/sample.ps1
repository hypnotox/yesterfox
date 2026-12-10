# DIAG (temporary): samples the machine about once a second into the given file.
param([string]$Out)
$counters = @(
  '\Processor(_Total)\% Processor Time',
  '\Memory\Available MBytes',
  '\Memory\Page Reads/sec',
  '\Memory\Page Writes/sec',
  '\Memory\Modified Page List Bytes',
  '\PhysicalDisk(*)\% Idle Time',
  '\PhysicalDisk(*)\Current Disk Queue Length',
  '\PhysicalDisk(*)\Disk Reads/sec',
  '\PhysicalDisk(*)\Disk Writes/sec',
  '\PhysicalDisk(*)\Disk Read Bytes/sec',
  '\PhysicalDisk(*)\Disk Write Bytes/sec',
  '\Process(*)\IO Read Bytes/sec',
  '\Process(*)\IO Write Bytes/sec',
  '\Process(*)\% Processor Time',
  '\Process(*)\Page Faults/sec',
  '\Process(*)\ID Process'
)
while ($true) {
  $now = (Get-Date).ToUniversalTime().ToString("HH:mm:ss.fff")
  try {
    $s = (Get-Counter -Counter $counters -ErrorAction SilentlyContinue).CounterSamples
  } catch { Add-Content -Path $Out -Value "$now error $_"; continue }
  $sys = @(); $disk = @(); $procs = @{}
  foreach ($c in $s) {
    $path = $c.Path -replace '^\\\\[^\\]+\\', ''
    $v = $c.CookedValue
    if ($path -like 'process(*') {
      if ($c.InstanceName -eq '_total' -or $c.InstanceName -eq 'idle') { continue }
      $name = $c.InstanceName
      if (-not $procs.ContainsKey($name)) { $procs[$name] = @(0, 0, 0, 0, 0) }
      if ($path -like '*io read bytes*') { $procs[$name][0] = $v }
      elseif ($path -like '*io write bytes*') { $procs[$name][1] = $v }
      elseif ($path -like '*page faults*') { $procs[$name][3] = $v }
      elseif ($path -like '*id process*') { $procs[$name][4] = $v }
      else { $procs[$name][2] = $v }
    } elseif ($path -like 'physicaldisk(*') {
      if ($c.InstanceName -eq '_total') { continue }
      $disk += "{0}|{1}={2:N0}" -f ($c.InstanceName -replace ' ', ''), ($path -replace '^.*\\', '' -replace '[^a-z]', ''), $v
    } else {
      $sys += "{0}={1:N0}" -f ($path -replace '^.*\\', '' -replace '[^a-z]', ''), $v
    }
  }
  $busy = $procs.GetEnumerator() | Where-Object { ($_.Value[0] + $_.Value[1]) -gt 1MB -or $_.Value[2] -gt 20 -or $_.Value[3] -gt 100 } |
    Sort-Object { -($_.Value[0] + $_.Value[1]) } | Select-Object -First 10 |
    ForEach-Object { "{0}/{5}:r{1:N1}:w{2:N1}:c{3:N0}:f{4:N0}" -f $_.Key, ($_.Value[0] / 1MB), ($_.Value[1] / 1MB), $_.Value[2], $_.Value[3], $_.Value[4] }
  Add-Content -Path $Out -Value ("{0} {1} | {2} | {3}" -f $now, ($sys -join ' '), ($disk -join ' '), ($busy -join ' '))
}
