#!/usr/bin/env python3
"""대시보드의 8개 에이전트를 Hermes 프로필(= 헤르메스 데스크탑 BOTS)로 동기화한다.

대시보드(profiles/staff_prompts.json)가 기준이다. 이 스크립트는 멱등이며 몇 번 실행해도 같은 결과가 된다.
  1. 과거 버전 프로필(정가연·이수 등)을 삭제한다.
  2. 에이전트 id(project_manager, ibpf, ...)와 같은 이름의 프로필이 없으면 default를 복제해 만든다.
  3. SOUL.md(시스템 프롬프트), 아바타, 표시 이름·설명(profile.yaml)을 대시보드 값으로 맞춘다.

사용법:  .venv/bin/python scripts/sync_hermes_profiles.py
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import yaml

ROOT_DIR = Path(__file__).resolve().parents[1]
HERMES_HOME = Path(os.environ.get("HERMES_HOME") or Path.home() / ".hermes")
PROFILES_DIR = HERMES_HOME / "profiles"
STAFF_PROMPTS = ROOT_DIR / "profiles" / "staff_prompts.json"

# office/core/events.js의 CANONICAL_STAFF_ORDER와 같은 순서
AGENT_IDS = ["project_manager", "ibpf", "comprehensive", "wholesale", "retail", "risk", "legal", "product"]
AGENT_COLOR = {
    "project_manager": "#3b6ea5",
    "ibpf": "#2b7a78",
    "comprehensive": "#6c4fb0",
    "wholesale": "#d95d4e",
    "retail": "#2e6b4f",
    "risk": "#b7791f",
    "legal": "#8b3a62",
    "product": "#475569",
}
# 대시보드 개편 전(과거 버전) 프로필. 데스크탑 BOTS에 남아 있으면 삭제한다.
LEGACY_PROFILES = [
    "jeonggayeon", "kimsangwoo", "kimuijae", "leejungmoo",
    "leesoo", "kimyujin", "namseohyun", "choimangi",
    "postmgmt", "engineer", "aidev", "ib", "pb", "trading", "kis-dev", "digital",
]


def hermes(*args: str, check: bool = True) -> subprocess.CompletedProcess:
    env = {**os.environ, "HERMES_QUIET": "1", "PYTHONUTF8": "1"}
    return subprocess.run(["hermes", *args], capture_output=True, text=True, env=env, check=check)


def load_agents() -> dict:
    saved = json.loads(STAFF_PROMPTS.read_text(encoding="utf-8"))
    missing = [i for i in AGENT_IDS if i not in saved]
    if missing:
        raise SystemExit(f"profiles/staff_prompts.json에 에이전트가 없습니다: {missing}")
    return {i: saved[i] for i in AGENT_IDS}


def soul_text(agent_id: str, entry: dict) -> str:
    prompt = (entry.get("systemPrompt") or "").strip()
    if not prompt:
        prompt = (ROOT_DIR / "profiles" / agent_id / "SOUL.md").read_text(encoding="utf-8").strip()
    return prompt + "\n"


def remove_legacy() -> list[str]:
    removed = []
    for name in LEGACY_PROFILES:
        if (PROFILES_DIR / name).is_dir():
            hermes("profile", "delete", name, "--yes", check=False)
            if (PROFILES_DIR / name).is_dir():  # delete가 실패하면 디렉터리를 직접 정리
                shutil.rmtree(PROFILES_DIR / name, ignore_errors=True)
            removed.append(name)
    return removed


def sync_agent(index: int, agent_id: str, entry: dict) -> str:
    pdir = PROFILES_DIR / agent_id
    created = False
    if not pdir.is_dir():
        hermes("profile", "create", agent_id, "--clone-from", "default", "--no-alias")
        created = True
    hermes("-p", agent_id, "config", "set", "terminal.cwd", str(ROOT_DIR), check=False)

    (pdir / "SOUL.md").write_text(soul_text(agent_id, entry), encoding="utf-8")

    avatar = ROOT_DIR / "characters" / "singles_cut" / f"staff_{entry['no']}.png"
    if avatar.is_file():
        (pdir / "assets").mkdir(parents=True, exist_ok=True)
        shutil.copy2(avatar, pdir / "assets" / "avatar.png")

    title = f"{entry['name']} ({entry['role']})"
    meta_path = pdir / "profile.yaml"
    meta = (yaml.safe_load(meta_path.read_text(encoding="utf-8")) if meta_path.is_file() else None) or {}
    bots = (meta.get("ui_meta") or {}).get("hermes-bots") or {}
    revisions = meta.get("_ui_meta_revisions") or {}
    meta.update(
        description=f"{entry.get('affil', entry['name'])} · {entry['role']}",
        description_auto=False,
        display_name=title,
        ui_meta={
            "hermes-bots": {
                **bots,
                "shape": "blobatar",
                "imageKind": "photo",
                "title": title,
                "color": AGENT_COLOR[agent_id],
                "custom": True,
                "created": bots.get("created") or int(time.time() * 1000) + index,
            }
        },
        _ui_meta_revisions={**revisions, "hermes-bots": int(revisions.get("hermes-bots", 0)) + 1},
    )
    meta_path.write_text(yaml.safe_dump(meta, allow_unicode=True, sort_keys=False), encoding="utf-8")
    return "created" if created else "updated"


def main() -> int:
    if not shutil.which("hermes"):
        print("hermes CLI를 찾을 수 없습니다.", file=sys.stderr)
        return 1
    agents = load_agents()
    removed = remove_legacy()
    if removed:
        print(f"과거 프로필 삭제: {', '.join(removed)}")
    for index, (agent_id, entry) in enumerate(agents.items()):
        status = sync_agent(index, agent_id, entry)
        print(f"[{status}] {agent_id:14} {entry['name']} ({entry['role']})")
    print(f"완료: 헤르메스 데스크탑 BOTS = 대시보드 에이전트 {len(agents)}명")
    return 0


if __name__ == "__main__":
    sys.exit(main())
