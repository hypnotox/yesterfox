# DIAG (temporary): random 64 KiB write-through writes to a file on C: until killed.
param([int]$Index)
$fs = New-Object IO.FileStream("C:\yf-load-$Index.bin", [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None, 4096, [IO.FileOptions]::WriteThrough)
$fs.SetLength(1GB)
$buf = New-Object byte[] 65536
$random = [Random]::new($Index)
while ($true) {
  $fs.Position = [long]$random.Next(0, 16384) * 65536
  $fs.Write($buf, 0, 65536)
}
