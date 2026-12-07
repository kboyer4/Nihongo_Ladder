# Maintainer: Kyle (local build)
# Build and install from this repository:  makepkg -si
# Network is used only while building (npm and cargo downloads). The installed app is offline.
pkgname=nihongo-ladder
pkgver=0.1.0
pkgrel=1
pkgdesc="Private, offline Japanese and Japan study app"
arch=('x86_64')
url="https://github.com/kboyer4/nihongo_ladder"
license=('custom:private')
depends=('webkit2gtk-4.1' 'gtk3' 'noto-fonts-cjk')
makedepends=('nodejs' 'npm' 'cargo')  # cargo comes from either the rust or the rustup package
optdepends=(
  'ollama: Sensei, the local tutor'
  'whisper.cpp: speech to text for speaking drills'
  'fcitx5-mozc: typing answers in kana with the system IME'
)
options=('!lto' '!debug')
source=()
sha256sums=()

_root() { echo "${startdir}"; }

prepare() {
  cd "$(_root)"
  npm ci --no-audit --no-fund
}

check() {
  cd "$(_root)"
  npm run validate:content
}

build() {
  cd "$(_root)"
  export CARGO_TARGET_DIR="$(_root)/src-tauri/target"
  npx tauri build --no-bundle
}

package() {
  cd "$(_root)"
  install -Dm755 src-tauri/target/release/nihongo-ladder "$pkgdir/usr/bin/nihongo-ladder"
  install -Dm644 packaging/nihongo-ladder.desktop "$pkgdir/usr/share/applications/nihongo-ladder.desktop"
  install -Dm644 src-tauri/icons/32x32.png   "$pkgdir/usr/share/icons/hicolor/32x32/apps/nihongo-ladder.png"
  install -Dm644 src-tauri/icons/64x64.png   "$pkgdir/usr/share/icons/hicolor/64x64/apps/nihongo-ladder.png"
  install -Dm644 src-tauri/icons/128x128.png "$pkgdir/usr/share/icons/hicolor/128x128/apps/nihongo-ladder.png"
  install -Dm644 src-tauri/icons/128x128@2x.png "$pkgdir/usr/share/icons/hicolor/256x256/apps/nihongo-ladder.png"
  install -Dm644 src-tauri/icons/icon.png    "$pkgdir/usr/share/icons/hicolor/512x512/apps/nihongo-ladder.png"
  install -Dm644 content/SOURCES.json "$pkgdir/usr/share/licenses/$pkgname/SOURCES.json"
}
