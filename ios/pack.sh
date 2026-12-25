#!/bin/sh
# iPhone アプリの材料を、指定したフォルダに並べる（GitHub Actions の build-ipa.yml が使う）。リポジトリの一番上で動かす。
# 例：sh ios/pack.sh /tmp/app ／ 出す前に ios/project.yml の CURRENT_PROJECT_VERSION を1つ上げること
set -e
T="$1"; W="$T/Resources/web"
mkdir -p "$W"
cp -r ios/project.yml ios/Sources "$T/"
cp -r ios/Resources/Assets.xcassets "$T/Resources/"
cp -r index.html manifest.webmanifest icon-*.png css js vendor "$W/"
