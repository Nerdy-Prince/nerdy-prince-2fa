#!/usr/bin/env bash
# Install / launch the Nerdy Prince 2FA extension quickly.
#
#   ./scripts/install.sh link      load the unpacked extension into Chrome (DEV)
#   ./scripts/install.sh package   build the distributable zip into dist/
#   ./scripts/install.sh pin       print the stable extension id
#   ./scripts/install.sh shortcut  install a desktop launcher
#
# The manifest carries a fixed `key`, so the extension id is stable across
# machines: bkpblmkodebempghccgllmjjgkgpmjfb
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EXT_ID="bkpblmkodebempghccgllmjjgkgpmjfb"
CHROME="${CHROME:-google-chrome-stable}"

cmd_link() {
  echo "Launching Chrome with the extension loaded from:"
  echo "  $ROOT"
  echo "Dev tip: this opens a throwaway profile so your main browser stays untouched."
  exec "$CHROME" \
    --user-data-dir="${NP2FA_PROFILE:-$HOME/.config/nerdy-prince-2fa-dev}" \
    --load-extension="$ROOT" \
    --disable-extensions-except="$ROOT" \
    --no-first-run --no-default-browser-check \
    "chrome-extension://$EXT_ID/popup.html"
}

cmd_package() {
  mkdir -p "$ROOT/dist"
  local out="$ROOT/dist/nerdy-prince-2fa-v$(node -p "require('$ROOT/package.json').version").zip"
  rm -f "$out"
  ( cd "$ROOT" && zip -rq "$out" \
      background.js content.js manifest.json popup.html sidepanel.html options.html \
      lib ui vendor icons README.md LICENSE CHANGELOG.md -x '*.DS_Store' )
  echo "built: $out"
}

cmd_pin() { echo "$EXT_ID"; }

cmd_shortcut() {
  local dir="$HOME/.local/bin"
  local apps="$HOME/.local/share/applications"
  mkdir -p "$dir" "$apps"
  cat > "$dir/nerdy-prince-2fa" <<EOF
#!/usr/bin/env bash
exec google-chrome-stable --user-data-dir="\$HOME/.config/nerdy-prince-2fa-dev" \\
  --load-extension="$ROOT" --disable-extensions-except="$ROOT" \\
  --no-first-run --no-default-browser-check \\
  "chrome-extension://$EXT_ID/popup.html"
EOF
  chmod +x "$dir/nerdy-prince-2fa"
  cat > "$apps/nerdy-prince-2fa.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Nerdy Prince 2FA
Comment=Private encrypted authenticator
Exec=$dir/nerdy-prince-2fa
Icon=$ROOT/icons/icon128.png
Terminal=false
Categories=Utility;Security;
EOF
  cp "$apps/nerdy-prince-2fa.desktop" "$HOME/Desktop/nerdy-prince-2fa.desktop" 2>/dev/null || true
  chmod +x "$HOME/Desktop/nerdy-prince-2fa.desktop" 2>/dev/null || true
  echo "installed: $apps/nerdy-prince-2fa.desktop and ~/Desktop/nerdy-prince-2fa.desktop"
}

case "${1:-}" in
  link) cmd_link ;;
  package) cmd_package ;;
  pin) cmd_pin ;;
  shortcut) cmd_shortcut ;;
  *) sed -n '2,10p' "$0"; exit 1 ;;
esac
