# DIAG (temporary): after a delay, keeps drive C: busy with random
# write-through writes for a while, as the stalls seen there did.
param([string]$Out, [int]$Delay = 50, [int]$Seconds = 240, [int]$Workers = 12)
function Note($text) { Add-Content -Path $Out -Value ("{0} {1}" -f (Get-Date).ToUniversalTime().ToString("HH:mm:ss.fff"), $text) }
Start-Sleep -Seconds $Delay
Note "starting $Workers writers on C:"
$worker = {
  param($index)
  $fs = New-Object IO.FileStream("C:\yf-load-$index.bin", 'OpenOrCreate', 'ReadWrite', 'None', 4096, [IO.FileOptions]::WriteThrough)
  $fs.SetLength(1GB)
  $buf = New-Object byte[] 65536
  $random = [Random]::new($index)
  while ($true) {
    $fs.Position = [long]$random.Next(0, 16384) * 65536
    $fs.Write($buf, 0, 65536)
  }
}
$procs = 1..$Workers | ForEach-Object {
  Start-Process pwsh -PassThru -WindowStyle Hidden -ArgumentList "-NoProfile", "-Command", "& { $worker } $_"
}
Start-Sleep -Seconds $Seconds
$procs | Stop-Process -Force -ErrorAction SilentlyContinue
Note "stopped the writers"
1..$Workers | ForEach-Object { Remove-Item "C:\yf-load-$_.bin" -Force -ErrorAction SilentlyContinue }
