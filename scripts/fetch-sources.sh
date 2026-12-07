#!/usr/bin/env bash
# Download the openly licensed source data into scripts/.cache (build time only; the app never does this).
# Run from the repository root, then `npm run import:dict`.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p .cache && cd .cache

curl -fSL -o JMdict_e.gz      https://www.edrdg.org/pub/Nihongo/JMdict_e.gz        # CC BY-SA 4.0 (EDRDG)
curl -fSL -o kanjidic2.xml.gz https://www.edrdg.org/kanjidic/kanjidic2.xml.gz      # CC BY-SA 4.0 (EDRDG)

clone() { # repo dir
  if [ -d "$2/.git" ]; then git -C "$2" pull -q --ff-only; else git clone -q --depth 1 "$1" "$2"; fi
}
clone https://github.com/KanjiVG/kanjivg kanjivg                 # CC BY-SA 3.0
clone https://github.com/mifunetoshiro/kanjium kanjium           # CC BY-SA 4.0 (pitch accents)
echo "Sources ready in scripts/.cache"
