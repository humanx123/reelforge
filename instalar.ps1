# ReelForge para Windows. Uso en PowerShell:
#   irm https://raw.githubusercontent.com/humanx123/reelforge/main/instalar.ps1 | iex
# Descarga la ultima version, la descomprime una sola vez en tu carpeta de usuario y crea un acceso directo.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $rel = Invoke-RestMethod 'https://api.github.com/repos/humanx123/reelforge/releases/latest'
  $file = $rel.assets | Where-Object { $_.name -like '*windows.zip' } | Select-Object -First 1
  if (-not $file) { throw 'La ultima version no trae el archivo para Windows.' }
  $dir = if ($env:REELFORGE_DIR) { $env:REELFORGE_DIR } else { Join-Path $env:USERPROFILE 'ReelForge\app' }
  $exe = Join-Path $dir 'ReelForge.exe'
  $new = "$dir.nuevo"; $old = "$dir.anterior"; $zip = "$dir.zip"
  if (Get-Process ReelForge -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }) { throw 'Cierra ReelForge y vuelve a ejecutar el comando.' }
  foreach ($p in $new, $old, $zip) { if (Test-Path $p) { Remove-Item $p -Recurse -Force } }
  New-Item -ItemType Directory -Force $new | Out-Null
  Write-Host "Descargando ReelForge $($rel.tag_name) ($([math]::Round($file.size / 1MB)) MB)..."
  Invoke-WebRequest $file.browser_download_url -OutFile $zip -UseBasicParsing
  if ((Get-Item $zip).Length -ne $file.size) { Remove-Item $zip; throw 'La descarga quedo incompleta. Intenta otra vez.' }
  if ($file.digest -like 'sha256:*' -and (Get-FileHash $zip -Algorithm SHA256).Hash -ne $file.digest.Substring(7)) { Remove-Item $zip; throw 'El archivo no coincide con el publicado. No se instalo.' }
  Write-Host 'Descomprimiendo. Puede tardar unos minutos...'
  & "$env:SystemRoot\System32\tar.exe" -xf $zip -C $new
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path (Join-Path $new 'ReelForge.exe'))) { throw 'No se pudo descomprimir. La version anterior sigue intacta.' }
  if (Test-Path $dir) { Move-Item $dir $old }
  Move-Item $new $dir
  foreach ($p in $old, $zip) { if (Test-Path $p) { Remove-Item $p -Recurse -Force } }
  if (-not $env:REELFORGE_DIR) {
    $lnk = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'ReelForge.lnk'))
    $lnk.TargetPath = $exe; $lnk.WorkingDirectory = $dir; $lnk.Save()
    Write-Host 'Listo. Abre ReelForge desde el acceso directo del escritorio.'
  } else { Write-Host "Listo: $exe" }
}
