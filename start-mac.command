#!/bin/bash
# 在 Mac 上雙擊此檔案即可啟動（需先安裝 Node.js：https://nodejs.org）
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "未安裝 Node.js，請先到 https://nodejs.org 下載 LTS 版本並安裝。"
  read -p "按 Enter 關閉…"; exit 1
fi
if [ ! -f .env ]; then
  read -s -p "請設定教師密碼（最少6個字元）：" PW; echo
  printf "TEACHER_PASSWORD=%s\nPORT=3000\n" "$PW" > .env
fi
( sleep 1.5; open "http://localhost:3000/teacher-login.html" ) &
node server.js
