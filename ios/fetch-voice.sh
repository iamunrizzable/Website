#!/bin/sh
# Puts Hallie's speech model (Kokoro-82M, Apache 2.0) where the build packs it into the app.
# It is too big for Git, so every build fetches it. Run before xcodegen.
set -eu
dir="$(cd "$(dirname "$0")" && pwd)/VoiceData"
file="$dir/kokoro-v1_0.safetensors"
[ -s "$file" ] && exit 0
curl -fL --retry 3 -o "$file.part" "https://huggingface.co/mlx-community/Kokoro-82M-bf16/resolve/main/kokoro-v1_0.safetensors"
mv "$file.part" "$file"
ls -l "$file"
