#!/usr/bin/env bash
# Holt echtes Firefox und eine virtuelle Soundkarte (PulseAudio) für die Tests. Einmal pro Rechner nötig, dauert unter einer Minute.
# Beides kommt von conda-forge: Mozillas eigene Server sind in Claudes Umgebung gesperrt. Nur für Linux (x86_64).
set -euo pipefail

HOME_DIR="${WAT_TEST_HOME:-$HOME/.cache/webaudiotool-tests}"
VERSION=2.10.0-1
SHA256=ac4e93e4e20c41525042e7c789efc6a3a615a954dfed52afebe83ddafe4199ad

mkdir -p "$HOME_DIR/micromamba"
cd "$HOME_DIR/micromamba"
if [ ! -x bin/micromamba ]; then
  curl -fsSL -o micromamba.tar.bz2 "https://conda.anaconda.org/conda-forge/linux-64/micromamba-$VERSION.tar.bz2"
  echo "$SHA256  micromamba.tar.bz2" | sha256sum -c --quiet
  tar xjf micromamba.tar.bz2 bin/micromamba
  rm micromamba.tar.bz2
fi

# create ersetzt eine vorhandene Installation, damit man immer das aktuelle Firefox bekommt.
./bin/micromamba create -y -q --no-rc -r "$HOME_DIR/root" -p "$HOME_DIR/env" -c conda-forge --override-channels firefox pulseaudio-daemon
"$HOME_DIR/env/bin/firefox" --version
