@echo off
REM 윈도우: 더블클릭하면 앱 허브가 켜지고 브라우저가 열립니다.
cd /d "%~dp0"
start "" "http://localhost:8790"
node hub\server.js
pause
