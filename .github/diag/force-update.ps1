# DIAG (temporary): forces a full update of Defender's definitions after a delay.
param([string]$Out, [int]$Delay = 50)
$mp = "$env:ProgramFiles\Windows Defender\MpCmdRun.exe"
function Note($text) { Add-Content -Path $Out -Value ("{0} {1}" -f (Get-Date).ToUniversalTime().ToString("HH:mm:ss.fff"), $text) }
Start-Sleep -Seconds $Delay
Note "removing definitions"
& $mp -RemoveDefinitions -All *>&1 | ForEach-Object { Note $_ }
Note "updating definitions"
& $mp -SignatureUpdate *>&1 | ForEach-Object { Note $_ }
Note "done"
