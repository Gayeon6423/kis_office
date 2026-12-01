#!/bin/bash
# KIS AI 가상오피스 — Hermes 칸반 상태 자동 갱신 (20초 주기)
cd "$(dirname "$0")" || exit 1
export HERMES_QUIET=1
export PATH="$PWD/.venv/bin:$HOME/.local/bin:$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
PY_BIN="$PWD/.venv/bin/python"
[ ! -x "$PY_BIN" ] && PY_BIN="python3"
OUT="kanban_status.js"; EVERY=20
echo "[KIS Office 자동 갱신] ${EVERY}초마다 $PWD/$OUT 갱신 ($PY_BIN). 끄려면 창을 닫으세요."
while true; do
  if JSON="$(hermes kanban list --json 2>/dev/null)" && [ -n "$JSON" ] && printf '%s' "$JSON" | "$PY_BIN" -c 'import sys,json; json.load(sys.stdin)' 2>/dev/null; then
    { printf 'window.KANBAN = '; printf '%s' "$JSON"; printf ';\n'; } > "$OUT.tmp" && mv -f "$OUT.tmp" "$OUT"
    echo "$(date '+%H:%M:%S') 갱신 완료 ($(printf '%s' "$JSON" | "$PY_BIN" -c 'import sys,json; print(len(json.load(sys.stdin)))')건)"
  else
    echo "$(date '+%H:%M:%S') 칸반 조회 실패 — 기본 샘플 스냅샷을 유지합니다."
  fi
  sleep "$EVERY"
done
