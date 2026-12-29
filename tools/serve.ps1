# שרת קטן שמגיש את קובצי הלוח למחשב הזה בלבד. אינו נגיש ממחשבים אחרים.
$ErrorActionPreference = 'Stop'
$port = 8765
$url = "http://localhost:$port/"
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\app'))
$types = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.ttf'='font/ttf'; '.txt'='text/plain; charset=utf-8' }

function Show-Message($text) {
  Add-Type -AssemblyName System.Windows.Forms
  $opt = [Windows.Forms.MessageBoxOptions]::RtlReading -bor [Windows.Forms.MessageBoxOptions]::RightAlign
  [void][Windows.Forms.MessageBox]::Show($text, 'לוח קולי', 'OK', 'Warning', 'Button1', $opt)
}
function Test-Running {
  try { return ((Invoke-WebRequest "${url}ping" -UseBasicParsing -TimeoutSec 2).Content -eq 'kol-board') } catch { return $false }
}
function Open-Board {
  if ($env:KOLBOARD_NO_BROWSER) { return }
  $chrome = foreach ($hive in 'HKCU:', 'HKLM:') {
    $key = "$hive\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe"
    if (Test-Path $key) { (Get-Item $key).GetValue('') }
  }
  $chrome = @($chrome | Where-Object { $_ -and (Test-Path $_) })[0]
  if (-not $chrome) { Show-Message 'לא נמצא Chrome במחשב הזה. צריך להתקין אותו ואז להפעיל שוב.'; exit 1 }
  Start-Process $chrome -ArgumentList '--new-window', $url
}

if (Test-Running) { Open-Board; exit 0 }

$listener = New-Object Net.HttpListener
$listener.Prefixes.Add($url)
try { $listener.Start() } catch {
  Show-Message "הלוח לא נפתח, כי תוכנה אחרת משתמשת בערוץ $port במחשב. הפעילו את המחשב מחדש ונסו שוב."
  exit 1
}
Open-Board

$idle = 0
$pending = $listener.GetContextAsync()
while ($idle -lt 600) {                       # עשר דקות בלי לוח פתוח: נסגר
  if (-not $pending.Wait(1000)) { $idle++; continue }
  $idle = 0
  $ctx = $pending.Result
  $pending = $listener.GetContextAsync()
  $res = $ctx.Response
  try {
    $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
    $res.Headers['Cache-Control'] = 'no-store'
    if ($path -eq '/ping') {
      $bytes = [Text.Encoding]::ASCII.GetBytes('kol-board')
      $res.ContentType = 'text/plain'
    } else {
      if ($path -eq '/') { $path = '/index.html' }
      $file = [IO.Path]::GetFullPath((Join-Path $root $path.TrimStart('/')))
      $type = $types[[IO.Path]::GetExtension($file).ToLower()]
      if ($type -and $file.StartsWith($root + '\') -and (Test-Path -LiteralPath $file -PathType Leaf)) {
        $bytes = [IO.File]::ReadAllBytes($file)
        $res.ContentType = $type
      } else {
        $res.StatusCode = 404
        $bytes = [Text.Encoding]::ASCII.GetBytes('not found')
      }
    }
    $res.ContentLength64 = $bytes.Length
    $res.OutputStream.Write($bytes, 0, $bytes.Length)
  } catch { } finally { try { $res.Close() } catch { } }
}
$listener.Stop()
