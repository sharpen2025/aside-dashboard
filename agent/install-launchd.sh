#!/bin/bash
# 업무 관제실 수집기를 1분마다 자동으로 돌리는 설치 스크립트 (맥 전용, 한 번만 실행)
# 사용법: 터미널에서  bash <이 파일 경로>
# 지우기: bash <이 파일 경로> remove
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
LABEL="com.sharpen.aside-dashboard"
PL="$HOME/Library/LaunchAgents/$LABEL.plist"
UIDN="$(id -u)"

if [ "$1" = "remove" ]; then
  launchctl bootout "gui/$UIDN" "$PL" 2>/dev/null || true
  rm -f "$PL"
  echo "자동 실행을 껐어요."
  exit 0
fi

NODE="$HOME/.aside/runtime/bin/node"
[ -x "$NODE" ] || NODE="$(command -v node || true)"
if [ -z "$NODE" ] || [ ! -x "$NODE" ]; then echo "node 를 찾지 못했어요. Aside가 설치된 맥인지 확인해 주세요."; exit 1; fi
if [ ! -f "$DIR/config.json" ] || [ ! -f "$DIR/token" ]; then echo "같은 폴더에 config.json 과 token 이 먼저 있어야 해요."; exit 1; fi

mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PL" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>$NODE</string><string>$DIR/dash.mjs</string><string>collect</string><string>--quiet</string></array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>StartInterval</key><integer>60</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$DIR/collector.log</string>
  <key>StandardErrorPath</key><string>$DIR/collector.log</string>
</dict>
</plist>
EOF
launchctl bootout "gui/$UIDN" "$PL" 2>/dev/null || true
launchctl bootstrap "gui/$UIDN" "$PL"
sleep 3
echo "설치 완료. 이제 1분마다 업무 관제실에 자동으로 올라가요."
tail -n 3 "$DIR/collector.log" 2>/dev/null || true
