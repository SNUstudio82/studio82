# RhythmicVisual v12-lite local server (Windows PowerShell 5.1+, no installs needed).
# Serves this folder at http://localhost:8123/ (or the next free port) and opens it in
# Chrome or Edge with autoplay allowed, so the jing sounds from the very first drawing.
#   .\start.ps1            app window
#   .\start.ps1 kiosk      full screen kiosk (Alt+F4 to leave)
#   .\start.ps1 -NoBrowser server only
param([string]$Mode = '', [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path))
$types = @{
  '.html' = 'text/html; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
  '.js' = 'text/javascript; charset=utf-8'; '.json' = 'application/json'
  '.vert' = 'text/plain; charset=utf-8'; '.frag' = 'text/plain; charset=utf-8'
  '.wav' = 'audio/wav'; '.svg' = 'image/svg+xml'; '.md' = 'text/plain; charset=utf-8'
}

$listener = $null
foreach ($port in 8123..8133) {
  $candidate = New-Object System.Net.HttpListener
  $candidate.Prefixes.Add("http://localhost:$port/")
  try { $candidate.Start(); $listener = $candidate; break } catch { $candidate.Close() }
}
if (-not $listener) { Write-Host 'No free port between 8123 and 8133.'; exit 1 }
$url = "http://localhost:$port/"
Write-Host "RhythmicVisual v12-lite: $url"
Write-Host 'Close this window to stop.'

if (-not $NoBrowser) {
  $browsers = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
  ) | Where-Object { $_ -and (Test-Path $_) }
  if ($browsers) {
    # A separate profile makes the autoplay flag apply even if the browser is already open.
    $profileDir = Join-Path $env:TEMP 'rhythm_visualiser_lite_browser'
    $browserArgs = @('--autoplay-policy=no-user-gesture-required', "--user-data-dir=`"$profileDir`"", '--no-first-run', '--no-default-browser-check')
    if ($Mode -eq 'kiosk') { $browserArgs += @('--kiosk', $url) } else { $browserArgs += @("--app=$url", '--window-size=1280,760') }
    Start-Process -FilePath $browsers[0] -ArgumentList $browserArgs
  } else {
    Write-Host 'Chrome/Edge not found: opening the default browser (the jing starts after the first click).'
    Start-Process $url
  }
}

try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    $response = $context.Response
    try {
      $path = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath)
      if ($path -eq '/') { $path = '/index.html' }
      $file = [IO.Path]::GetFullPath((Join-Path $root ($path.TrimStart('/') -replace '/', '\')))
      if (-not $file.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $file -PathType Leaf)) {
        $response.StatusCode = 404
        $body = [Text.Encoding]::UTF8.GetBytes('Not found')
      } else {
        $extension = [IO.Path]::GetExtension($file).ToLowerInvariant()
        $response.ContentType = if ($types.ContainsKey($extension)) { $types[$extension] } else { 'application/octet-stream' }
        $response.Headers.Add('Cache-Control', 'no-store')
        $body = [IO.File]::ReadAllBytes($file)
      }
      $response.ContentLength64 = $body.Length
      $response.OutputStream.Write($body, 0, $body.Length)
    } catch {
      Write-Host $_.Exception.Message
    } finally {
      $response.Close()
    }
  }
} finally {
  $listener.Stop()
}
