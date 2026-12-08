#!/bin/bash
# 重新生成教程视频（界面改了以后跑一遍）。需要 node + playwright、python3 + numpy、ffmpeg。
# 用法：bash tools/tutorial/build.sh    成品在 tools/tutorial/build/ 里
set -e
T="$(cd "$(dirname "$0")" && pwd)"; R="$(cd "$T/../.." && pwd)"
mkdir -p "$T/build"
(cd "$R" && python3 -m http.server 8765 >/dev/null 2>&1) & P1=$!
(cd "$T" && python3 -m http.server 8766 >/dev/null 2>&1) & P2=$!
trap 'kill $P1 $P2 2>/dev/null' EXIT
sleep 1
node "$T/record.js"
cd "$T/build"
python3 "$T/audio.py"
python3 "$T/build_video.py"
ffmpeg -v error -y -f concat -safe 0 -i concat.txt -vf "fps=30,scale=1080:1920,format=yuv420p" -c:v libx264 -preset medium -crf 20 silent.mp4
ffmpeg -v error -y -i silent.mp4 -i audio.wav -c:v copy -c:a aac -b:a 160k -shortest -movflags +faststart full.mp4
rm -rf out && python3 "$T/cut.py"
echo "完成：$T/build/full.mp4 和 $T/build/out/"
