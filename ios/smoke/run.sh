#!/bin/sh
# 模擬の iPhone にアプリを入れて2回開き、アプリが書いた結果（smoke.json）を出す。結果が出なければ失敗にする
# 使い方：run.sh アプリ 名札 画面の絵の置き場
set -e
APP="$1"; ID="$2"; OUT="$3"; mkdir -p "$OUT"
U=$(xcrun simctl list devices available -j | python3 -c 'import json,sys;d=json.load(sys.stdin)["devices"];L=[(k,x["udid"]) for k,v in d.items() if "iOS" in k for x in v if x["name"].startswith("iPhone 1")];print(sorted(L)[-1][1])')
xcrun simctl boot "$U"; xcrun simctl bootstatus "$U" -b >/dev/null
xcrun simctl install "$U" "$APP"
for n in 1 2; do
  D=$(xcrun simctl get_app_container "$U" "$ID" data); rm -f "$D"/tmp/smoke*
  xcrun simctl launch "$U" "$ID"
  i=0; while [ ! -s "$D/tmp/smoke.json" ] && [ $i -lt 200 ]; do sleep 2; i=$((i+1)); [ $i = 4 ] && xcrun simctl io "$U" screenshot "$OUT/$n-open.png" >/dev/null 2>&1 || true; done
  sleep 2; xcrun simctl io "$U" screenshot "$OUT/$n-end.png" >/dev/null 2>&1 || true
  echo "== $n 回目"; cat "$D/tmp/smoke.json"; echo; ls -l "$D/tmp" | grep smoke || true
  sips -Z 700 -s format jpeg -s formatOptions 45 "$OUT/$n-end.png" --out "$OUT/$n.jpg" >/dev/null && echo "JPG$n:$(base64 < "$OUT/$n.jpg" | tr -d '\n')"
  xcrun simctl terminate "$U" "$ID" || true; sleep 1
done
