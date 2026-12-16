#!/usr/bin/env bash
# Creates a Windows desktop shortcut that starts the map (WSL dev server + browser).
# Run from WSL:  npm run shortcut
set -euo pipefail
cd "$(dirname "$0")/.."
PROJECT="$(pwd)"
DISTRO="${WSL_DISTRO_NAME:?Ezt WSL-ben kell futtatni}"

WIN_APPDATA="$(powershell.exe -NoProfile -Command '$env:LOCALAPPDATA' | tr -d '\r')"
DEST_WIN="$WIN_APPDATA\\GTAIV-Map"
DEST="$(wslpath "$DEST_WIN")"
mkdir -p "$DEST"

sed -e "s|__DISTRO__|$DISTRO|g" -e "s|__PROJECT__|$PROJECT|g" launcher/start.bat.template | sed 's/$/\r/' > "$DEST/start.bat"
cp launcher/icon.ico "$DEST/icon.ico"

powershell.exe -NoProfile -Command "
  \$desktop = [Environment]::GetFolderPath('Desktop');
  \$s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path \$desktop 'GTA IV térkép.lnk'));
  \$s.TargetPath = '$DEST_WIN\\start.bat';
  \$s.WorkingDirectory = '$DEST_WIN';
  \$s.IconLocation = '$DEST_WIN\\icon.ico,0';
  \$s.WindowStyle = 7;
  \$s.Description = 'GTA IV Liberty City 100% térkép';
  \$s.Save();
  Write-Output (Join-Path \$desktop 'GTA IV térkép.lnk')
" | tr -d '\r'
echo "Kész. Indító: $DEST_WIN\\start.bat"
