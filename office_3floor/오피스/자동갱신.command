#!/bin/bash
# 오피스 운영판 자동 갱신 — 20초마다 칸반을 파일로 뽑아 kanban_status.js 를 갱신한다.
# 더블클릭하면 이 창이 뜬 채로 계속 돈다. 끄려면 이 창을 닫는다(Cmd+W 또는 Ctrl+C). 칸반 원본은 읽기만 한다.
cd "$(dirname "$0")" || exit 1
[ -f .hermes_home ] && export HERMES_HOME="$(cat .hermes_home)"
export PATH="$HOME/.local/bin:$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
OUT="kanban_status.js"; EVERY=20
echo "[자동 갱신] ${EVERY}초마다 $PWD/$OUT 갱신. 끄려면 이 창을 닫으세요."
while true; do
  if JSON="$(hermes kanban list --json 2>/dev/null)" && [ -n "$JSON" ] && printf '%s' "$JSON" | python3 -c 'import sys,json; json.load(sys.stdin)' 2>/dev/null; then
    { printf 'window.KANBAN = '; printf '%s' "$JSON"; printf ';\n'; } > "$OUT.tmp" && mv -f "$OUT.tmp" "$OUT"
    echo "$(date '+%H:%M:%S') 갱신 완료 ($(printf '%s' "$JSON" | python3 -c 'import sys,json; print(len(json.load(sys.stdin)))')건)"
  else
    echo "$(date '+%H:%M:%S') 칸반을 읽지 못했습니다. Hermes 설치·로그인을 확인하세요."
  fi
  sleep "$EVERY"
done
