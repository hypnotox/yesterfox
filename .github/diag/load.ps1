# DIAG (temporary): after a delay, keeps drive C: busy for a while.
param([string]$Out, [int]$Delay = 50, [int]$Seconds = 300, [int]$Workers = 8)
function Note($text) { Add-Content -Path $Out -Value ("{0} {1}" -f (Get-Date).ToUniversalTime().ToString("HH:mm:ss.fff"), $text) }
Start-Sleep -Seconds $Delay
Note "starting $Workers writers on C:"
$procs = 1..$Workers | ForEach-Object {
  Start-Process pwsh -PassThru -WindowStyle Hidden -ArgumentList "-NoProfile", "-File", "$PSScriptRoot\writer.ps1", "-Index", "$_"
}
Start-Sleep -Seconds $Seconds
$procs | ForEach-Object { Note ("writer {0} exited: {1}" -f $_.Id, $_.HasExited) }
$procs | Stop-Process -Force -ErrorAction SilentlyContinue
Note "stopped the writers"
Start-Sleep -Seconds 2
1..$Workers | ForEach-Object { Remove-Item "C:\yf-load-$_.bin" -Force -ErrorAction SilentlyContinue }
