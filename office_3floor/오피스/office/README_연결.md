# 오피스 운영판 — 실제 칸반 상태 연결 안내

이 폴더는 메이크콘텐츠 AI 오피스 화면입니다. `index.html`을 브라우저로 열면 3층 건물에 직원 15명이 서 있습니다.
`index.html?live=1` 로 열면 샘플 업무가 돌지 않고, 외부 스크립트가 넣어 주는 실제 상태만 표시합니다.

## 연결 방식 (읽기 전용)

화면은 칸반을 직접 읽지 않습니다. 직원이 내보낸 사본 파일을 읽습니다.

1. `../kanban_status.js` — 칸반 상태 사본. `hermes kanban list --json` 결과를 그대로 `window.KANBAN = [...]` 에 담은 파일.
2. `src/kanban_live.js` — 사본을 읽어 화면에 얹는 연결 스크립트. 이 파일을 만드는 것이 연결 작업입니다.

두 파일은 `index.html`이 이미 불러오도록 되어 있습니다. 없으면 조용히 건너뜁니다.

## kanban_status.js 형식

```js
window.KANBAN = [
  { "id": "t_2afdf5d3", "title": "온담공방 콘텐츠 대행 계약 구조 검토", "status": "done", "assignee": "blog", "result": "...", "completed_at": "...", "started_at": "..." },
  ...
];
```

`assignee`는 본부 이름입니다. `blog` → 블로그 본부, `cardnews` → 카드뉴스 본부, `shortform` → 숏폼 본부, `default` → 총괄본부.
`status`는 `queued`, `running`, `done` 중 하나입니다(`blocked`, `failed`도 올 수 있음).

## 화면이 제공하는 함수 (window.OFFICE)

| 함수 | 설명 |
|---|---|
| `OFFICE.staff` | 직원 15명 `[{id, no, name, role, dept}]`. `dept`는 `hq`, `blog`, `card`, `short` |
| `OFFICE.setState(id, {state, message, bubble, result})` | 한 직원의 상태. `state`는 `idle`(대기) `working`(작업) `review`(검수) `done`(완료) 중 하나. `message`는 지금 하는 일 한 줄. `bubble: true`면 말풍선으로도 표시 |
| `OFFICE.setDept(dept, {…})` | 그 본부 직원 전원에게 같은 상태 |
| `OFFICE.clearAll()` | 전원 대기로 |
| `OFFICE.setBoard(items)` | 왼쪽 "진행 업무" 패널에 목록 표시. `items = [{id, title, dept, status: "queued"|"running"|"done", result}]` |

## 연결 스크립트가 해야 할 일

1. `window.KANBAN` 이 없으면 아무것도 하지 않는다.
2. 태스크를 `assignee`로 본부에 나눈다. 본부 이름 대응: `blog`→`blog`, `cardnews`→`card`, `shortform`→`short`, `default`→`hq`.
3. 진행 업무마다 개인 담당자를 정한다. 태스크의 현재 단계·제목·본문에 직원 이름이 있으면 우선하고, 없으면 본부장, 본부장이 이미 다른 업무를 맡았으면 남은 본부원 순서로 배정한다.
4. `running` 태스크의 실제 담당자만 `working`, 대기·검토 상태 태스크의 실제 담당자만 `review`로 표시한다. 같은 본부에서 여러 업무가 동시에 진행되면 서로 다른 직원에게 병렬 배정한다.
5. 새 진행 업무를 처음 발견하면 한도윤이 본부장 자리로 이동해 지시한다. 실무자가 따로 배정된 업무는 본부장이 해당 직원 자리로 이동해 다시 인계하며, 완료 후 실제 담당 직원의 작업 상태를 유지한다.
6. 본부의 가장 최근 `done` 태스크가 있으면 본부장 `result`에 결과물 위치를 넣는다(`result` 필드가 있으면 그 값, 없으면 제목).
7. 총괄본부(`hq`)는 `default` 태스크로 같은 규칙을 적용한다.
8. 전체 태스크를 `OFFICE.setBoard`에 넘긴다(최신순 20개까지).
9. `window.OFFICE`가 아직 없으면 `DOMContentLoaded` 뒤에 실행한다.

칸반 원본(kanban.db)은 절대 읽거나 고치지 않습니다. 사본 파일만 읽습니다.

## 자동 갱신

- macOS에서는 이 폴더의 `자동갱신.command`를 더블클릭하면 20초마다 `hermes kanban list --json` 결과를 `../kanban_status.js`에 안전하게 갱신합니다. Hermes 설치와 로그인이 필요하며, 이 창을 닫거나 `Ctrl+C`를 누르면 멈춥니다.
- `src/kanban_live.js`는 5초마다 캐시를 우회해 사본을 다시 읽고, 내용이 달라졌을 때만 직원 상태와 업무 목록을 다시 투영합니다.
- `자동갱신.command`를 처음 실행한 뒤에는 `?live=1` 화면을 한 번 새로고침해 연결 코드를 불러오세요. 그 뒤에는 새로고침이 필요 없습니다.
- 이 배포본에는 로그인 항목이나 별도 Python 갱신 스크립트가 들어 있지 않습니다.
