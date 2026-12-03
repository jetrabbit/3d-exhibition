#!/usr/bin/env bash
# 一鍵產生解說影片：bash video/build.sh   →  video/build/elysium-explainer.mp4
# 需要：Node.js + Playwright（Chromium）、Python 3 + numpy + edge-tts、ffmpeg
set -euo pipefail
cd "$(dirname "$0")"
SCENES="s1-intro s2-controls s3-dialogue s4-hall1 s5-hall2 s6-hall3 s7-views s8-exit s9-credits"

echo "① 旁白語音"
python3 tts.py

echo "② 本機伺服器"
(cd .. && python3 -m http.server 8123 >/dev/null 2>&1) & SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
sleep 1

echo "③ 逐格錄製畫面"
for s in $SCENES; do node record.js "$s" > "build/$s.log" 2>&1 & done
wait
tail -qn1 build/s*.log

echo "④ 配樂與混音、字幕"
python3 audio.py

echo "⑤ 編碼影片"
: > build/concat.txt
for s in $SCENES; do
  ffmpeg -v error -y -framerate 24 -i "build/frames/$s/f%05d.jpg" -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -r 24 "build/$s.mp4"
  echo "file '$s.mp4'" >> build/concat.txt
done
ffmpeg -v error -y -f concat -safe 0 -i build/concat.txt -i build/mix.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k -movflags +faststart -shortest build/elysium-explainer.mp4
echo "完成：video/build/elysium-explainer.mp4"
