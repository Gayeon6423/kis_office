#!/bin/bash
# KIS AI 가상오피스 시작 스크립트 (.venv 가상환경 자동 생성·활성화 후 서버 실행)
cd "$(dirname "$0")" || exit 1

if [ ! -d ".venv" ]; then
  echo "[KIS Office] .venv 가상환경을 생성합니다..."
  python3 -m venv .venv
  .venv/bin/pip install -q -r requirements.txt
fi

source .venv/bin/activate
# 헤르메스 데스크탑 BOTS를 대시보드 에이전트와 동일하게 맞춘다(멱등)
.venv/bin/python scripts/sync_hermes_profiles.py || echo "[KIS Office] 프로필 동기화 실패 - hermes 설치를 확인하세요"
exec .venv/bin/python run_office.py
