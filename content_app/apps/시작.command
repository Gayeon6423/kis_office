#!/bin/zsh
# 맥: 더블클릭하면 앱 허브가 켜지고 브라우저가 열립니다.
cd "$(dirname "$0")"
( sleep 2; open "http://localhost:8790" ) &
node hub/server.js
