# שרת קטן שמגיש את קובצי הלוח למחשב הזה בלבד. אינו נגיש ממחשבים אחרים.
$ErrorActionPreference = 'Stop'
$port = if ($env:KOLBOARD_PORT) { [int]$env:KOLBOARD_PORT } else { 8765 }
$url = "http://localhost:$port/"
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\app'))
$data = if ($env:KOLBOARD_DATA) { $env:KOLBOARD_DATA } else { [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\שיעורים')) }
$logs = if ($env:KOLBOARD_DATA) { $env:KOLBOARD_DATA } else { [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\יומני בדיקה')) }
[void][IO.Directory]::CreateDirectory($data)
$images = Join-Path $data 'תמונות'
[void][IO.Directory]::CreateDirectory($logs)
[void][IO.Directory]::CreateDirectory($images)
$types = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.ttf'='font/ttf'; '.txt'='text/plain; charset=utf-8'; '.png'='image/png'; '.jpg'='image/jpeg'; '.gif'='image/gif' }
$imageName = '^[a-z0-9-]{6,60}\.(png|jpg|gif)$'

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

# שיעורים והגדרות נשמרים כקבצים בתיקייה "שיעורים", ו-OneDrive מסנכרן אותם בין המחשבים.
function Read-DataFile($file) {
  try { return [IO.File]::ReadAllText($file, [Text.Encoding]::UTF8).Trim() -replace '[\r\n]+', ' ' } catch { return '' }
}
function Write-DataFile($file, [byte[]]$bytes) {
  $tmp = "$file.tmp"
  for ($try = 1; ; $try++) {                  # OneDrive עלול לנעול את הקובץ לרגע
    try {
      [IO.File]::WriteAllBytes($tmp, $bytes)
      if ([IO.File]::Exists($file)) { [IO.File]::Replace($tmp, $file, [NullString]::Value) } else { [IO.File]::Move($tmp, $file) }
      return
    } catch { if ($try -ge 4) { throw }; Start-Sleep -Milliseconds 150 }
  }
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
    } elseif ($path -eq '/version') {
      # משתנה בכל פעם שאחד מקובצי הלוח מתעדכן
      $latest = Get-ChildItem -LiteralPath $root -Recurse -File | Sort-Object LastWriteTimeUtc | Select-Object -Last 1
      $bytes = [Text.Encoding]::ASCII.GetBytes($latest.LastWriteTimeUtc.ToString('yyyyMMdd-HHmmss'))
      $res.ContentType = 'text/plain'
    } elseif ($path.StartsWith('/data/')) {
      # רק הלוח עצמו רשאי לקרוא ולכתוב: אתר אחר אינו יכול לשלוח את הכותרת הזו
      $req = $ctx.Request
      $res.ContentType = 'text/plain; charset=utf-8'
      $bytes = [byte[]]@()
      $name = $path.Substring(6)
      if ($req.Headers['X-Kol-Board'] -ne '1' -or ($req.Headers['Origin'] -and "$($req.Headers['Origin'])/" -ne $url)) {
        $res.StatusCode = 403
      } elseif ($req.HttpMethod -eq 'GET' -and $name -eq 'lessons') {
        $all = Get-ChildItem -LiteralPath $data -Filter 'lesson-*.json' -File | ForEach-Object { Read-DataFile $_.FullName }
        $bytes = [Text.Encoding]::UTF8.GetBytes(($all -join "`n"))
      } elseif ($req.HttpMethod -eq 'GET' -and $name -eq 'settings') {
        $bytes = [Text.Encoding]::UTF8.GetBytes((Read-DataFile (Join-Path $data 'settings.json')))
      } elseif ($req.HttpMethod -eq 'PUT' -and $name -cmatch '^(settings|log|lesson-[a-z0-9-]{1,60})$' -and $req.ContentLength64 -gt 0 -and $req.ContentLength64 -le 5MB) {
        $body = New-Object IO.MemoryStream
        $req.InputStream.CopyTo($body)
        $target = if ($name -eq 'log') { Join-Path $logs "log-$env:COMPUTERNAME.json" } else { Join-Path $data "$name.json" }
        Write-DataFile $target $body.ToArray()
      } elseif ($req.HttpMethod -eq 'PUT' -and $name.StartsWith('image/') -and $name.Substring(6) -cmatch $imageName -and $req.ContentLength64 -gt 0 -and $req.ContentLength64 -le 30MB) {
        $body = New-Object IO.MemoryStream
        $req.InputStream.CopyTo($body)
        Write-DataFile (Join-Path $images $name.Substring(6)) $body.ToArray()
      } else {
        $res.StatusCode = 400
      }
    } elseif ($path.StartsWith('/image/')) {
      $name = $path.Substring(7)
      $file = Join-Path $images $name
      $res.Headers['Cross-Origin-Resource-Policy'] = 'same-origin' # אתר אחר אינו יכול להציג את התמונות
      if ($name -cmatch $imageName -and (Test-Path -LiteralPath $file -PathType Leaf)) {
        $bytes = [IO.File]::ReadAllBytes($file)
        $res.ContentType = $types[[IO.Path]::GetExtension($file)]
        $res.Headers['Cache-Control'] = 'private, max-age=31536000, immutable'
      } else {
        $res.StatusCode = 404
        $bytes = [Text.Encoding]::ASCII.GetBytes('not found')
      }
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
  } catch { try { $res.StatusCode = 500 } catch { } } finally { try { $res.Close() } catch { } }
}
$listener.Stop()
