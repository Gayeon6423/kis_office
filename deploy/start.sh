#!/bin/sh
# 컨테이너 시작 스크립트: Hermes 설정과 에이전트 프로필 8개를 준비한 뒤 서버를 실행한다.
set -u

mkdir -p "$HERMES_HOME" "$KIS_WORK_DIR"
# 사용할 Copilot 모델은 KIS_COPILOT_MODEL로 바꿀 수 있다(계정에서 허용된 모델이어야 한다).
sed "s|^  default:.*|  default: ${KIS_COPILOT_MODEL:-gpt-4.1}|" /app/deploy/hermes-config.yaml > "$HERMES_HOME/config.yaml"

if [ -z "${GH_TOKEN:-}${COPILOT_GITHUB_TOKEN:-}" ]; then
  echo "[deploy] 경고: GH_TOKEN(Copilot 토큰)이 설정되지 않아 AI 호출이 실패합니다."
fi
if [ -z "${KIS_APP_PASSWORD:-}" ]; then
  echo "[deploy] 경고: KIS_APP_PASSWORD가 없어 누구나 접속할 수 있습니다."
fi

python /app/scripts/sync_hermes_profiles.py || echo "[deploy] 경고: Hermes 프로필 동기화에 실패했습니다. 업무 호출이 실패할 수 있습니다."

exec python /app/run_office.py
