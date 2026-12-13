# ReelForge para Windows. Uso en PowerShell:
#   irm https://raw.githubusercontent.com/humanx123/reelforge/main/instalar.ps1 | iex
# Descarga la ultima version portable, la guarda en tu carpeta de usuario y crea un acceso directo.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $rel = Invoke-RestMethod 'https://api.github.com/repos/humanx123/reelforge/releases/latest'
  $file = $rel.assets | Where-Object { $_.name -like '*portable.exe' } | Select-Object -First 1
  if (-not $file) { throw 'La ultima version no trae el archivo portable.' }
  $dir = if ($env:REELFORGE_DIR) { $env:REELFORGE_DIR } else { Join-Path $env:USERPROFILE 'ReelForge\app' }
  New-Item -ItemType Directory -Force $dir | Out-Null
  $exe = Join-Path $dir 'ReelForge.exe'
  Write-Host "Descargando ReelForge $($rel.tag_name) ($([math]::Round($file.size / 1MB)) MB)..."
  Invoke-WebRequest $file.browser_download_url -OutFile "$exe.nuevo" -UseBasicParsing
  if ((Get-Item "$exe.nuevo").Length -ne $file.size) { Remove-Item "$exe.nuevo"; throw 'La descarga quedo incompleta. Intenta otra vez.' }
  if ($file.digest -like 'sha256:*' -and (Get-FileHash "$exe.nuevo" -Algorithm SHA256).Hash -ne $file.digest.Substring(7)) { Remove-Item "$exe.nuevo"; throw 'El archivo no coincide con el publicado. No se instalo.' }
  try { Move-Item "$exe.nuevo" $exe -Force } catch { throw 'Cierra ReelForge y vuelve a ejecutar el comando.' }
  if (-not $env:REELFORGE_DIR) {
    $lnk = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'ReelForge.lnk'))
    $lnk.TargetPath = $exe; $lnk.WorkingDirectory = $dir; $lnk.Save()
    Write-Host 'Listo. Abre ReelForge desde el acceso directo del escritorio.'
  } else { Write-Host "Listo: $exe" }
}
