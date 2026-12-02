# KIS AI 가상오피스 (KIS AI Office)

한국투자증권(KIS) 종합금융 업무를 **8개 AI 에이전트**가 나눠서 처리하는 가상 오피스입니다. 대표가 업무를 지시하면 에이전트들이 각자의 역할 정의서(소속·핵심 책임·판단 기준)에 따라 작업 산출물을 만들고, **디지털(총괄 매니저)이 그 산출물을 자료로 하나의 통합 업무 보고서**를 작성합니다. 모든 생성은 GitHub Copilot(Hermes provider `copilot`)을 사용합니다.

## 1. AI 에이전트 8인

화면 표기는 `이름 (직책)` 형식입니다. 에이전트 id는 Hermes 프로필명·`profiles/<id>/` 폴더명과 같습니다.

| 층 | id | 에이전트 | 소속 | 한 줄 역할 |
|---|---|---|---|---|
| 2F | `digital` | 디지털 (총괄 매니저) | AI 오피스 운영·PMO | 업무 분해·배정, 딜 심사 일정(D-22~D-Day) 등록, 딜 카드·조달-운용 대시보드 통합, 주간 오피스 브리핑 |
| 2F | `ibpf` | IB·PF (딜 소싱 매니저) | IB그룹 + 부동산금융(PF)그룹 + 글로벌사업부 | 4개 자산군 딜 카드 작성, 구조·트랜치 설계, 심사 자료 제공 |
| 2F | `comprehensive` | 종합금융본부 (투자운용 리드 · 허브) | 기업금융·글로벌투자·대체투자·자산분석·IMA투자 운용부 | 딜 1차 스크리닝, 조달-운용 계획, 포트폴리오 전략, 투자운용협의체 주관 |
| 2F | `wholesale` | 홀세일 (기관 조달·세일즈 매니저) | 법인·기관 영업 | 기관 자금 유치, 시장 금리·수급 정리, 셀다운·Exit |
| 1F | `retail` | 리테일(PB) (리테일 조달 매니저) | PB·WM | 발행어음·IMA 금리 비교, 상품 믹스 제안, 고객용 리포트·VOC |
| 1F | `risk` | 심사·리스크관리부 (심사·한도 매니저) | 심사부/글로벌심사부 + 리스크관리부 | 심사 쟁점, NCR 한도·자산군 가이드라인, 유동성 점검 |
| 1F | `legal` | 법무지원부 (법무·컴플라이언스 매니저) | 법무지원부/해외법무지원부 + 준법감시 | 계약 쟁점·승인조건 대조표, 설명의무 검수, 이해상충·정보교류 차단 |
| 1F | `postmgmt` | 투자·재무관리부 (사후관리·재무 매니저) | 투자관리부 + 재무관리부 + 결제업무부 | 기표·인출, 사후 모니터링, 충당금·손상, 상환 자금 |

각 에이전트의 전체 정의서는 [`profiles/<id>/SOUL.md`](profiles) 입니다. 대시보드 우측의 **시스템 프롬프트** 편집기에서 수정하면 `profiles/staff_prompts.json`에 저장되고, **다음 업무부터 AI 프롬프트에 그대로 반영**됩니다(`↺ 기본값 복원`은 `SOUL.md`로 되돌림).

## 2. 업무가 처리되는 흐름

1. 대표가 업무를 입력하고(또는 `📋 샘플 업무 지시`) 담당 에이전트를 고릅니다(기본 8명 전원).
2. **1단계 – 에이전트 산출물**: 선택된 에이전트 각각의 역할 정의서를 담은 프롬프트로 Copilot이 에이전트별 `headline + 세부 항목`을 생성합니다 (`POST /api/market-event`).
3. 화면에서는 에이전트들이 연쇄(디지털 → IB·PF → 종합금융본부 → 홀세일 → 리테일(PB) → 심사·리스크관리부 → 법무지원부 → 투자·재무관리부)로 이동·인계하며 **업무 보고** 카드를 올립니다.
4. **2단계 – 통합 보고서**: 위 애니메이션이 진행되는 동안 디지털이 1단계 산출물을 자료로 **주제별로 재구성한 하나의 보고서**(요약·주제별 섹션·후속 조치 표)를 작성합니다 (`POST /api/final-report`). 에이전트별로 나열하지 않고, 서로 상충하거나 확인이 필요한 부분도 보고서에 표시합니다.
5. **업무 결과물** 카드에서 통합 보고서를 확인하고 `📋 내용 복사` · `📄 Word` · `🖨️ PDF`(인쇄 → PDF로 저장) · `🌐 HTML`로 복사·다운로드합니다. 서버에는 `reports/<id>_통합업무보고서.md`로도 저장됩니다.

Copilot 호출이 실패하거나 시간이 초과되면(1단계 120초 / 2단계 120초) 자동으로 템플릿 산출물, 그리고 에이전트 산출물을 주제별로 재구성한 템플릿 통합 보고서로 대체되며, 화면에서 `🤖 Copilot` 배지로 AI 생성 여부를 구분합니다.

## 3. 실행 방법

### 방법 A. Python `.venv` 가상환경 (권장)
```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
source .venv/bin/activate
python run_office.py     # http://localhost:8795
.venv/bin/pytest         # 테스트
```

### 방법 B. Node.js
```bash
npm start   # http://localhost:8795
npm test
```

- `?live=1` 파라미터로 열면 `kanban_status.js`의 Hermes 칸반 상태를 5초마다 읽어 인계 애니메이션을 표시합니다. 칸반 assignee는 에이전트 id(`digital`, `ibpf`, `comprehensive`, `wholesale`, `retail`, `risk`, `legal`, `postmgmt`)를 씁니다.

### GitHub Copilot 연결 (Hermes) · 헤르메스 데스크탑과 동일 동작
- 대시보드의 8개 에이전트(`digital`, `ibpf`, `comprehensive`, `wholesale`, `retail`, `risk`, `legal`, `postmgmt`)는 **같은 이름의 Hermes 프로필 = 헤르메스 데스크탑 BOTS**입니다. 서버는 에이전트마다 `hermes -p <id> -z "<업무 요청>"` 을 병렬로 호출하고, 통합 보고서는 `hermes -p digital` 이 작성합니다.
- 역할 정의·판단 기준은 각 프로필의 `SOUL.md`(= 대시보드의 시스템 프롬프트)가 담고 있어서, 데스크탑에서 같은 봇에게 같은 요청을 보낸 것과 동일하게 동작합니다. 대시보드에서 프롬프트를 저장하면 `~/.hermes/profiles/<id>/SOUL.md`에도 즉시 반영됩니다.
- **최초 1회(또는 프로필이 사라졌을 때)** 아래 명령으로 데스크탑 BOTS를 대시보드 기준으로 맞춥니다. 과거 버전 봇(정가연·이수 등)을 삭제하고, 8개 프로필을 만들고, `SOUL.md`·아바타·표시 이름을 동기화합니다. 몇 번 실행해도 결과가 같습니다.
  ```bash
  .venv/bin/python scripts/sync_hermes_profiles.py   # 또는 npm run sync-profiles
  ```
- 일부 에이전트가 실패(타임아웃 등)하면 한 번 재시도하고, 그래도 실패한 에이전트만 대시보드가 템플릿으로 채웁니다. 프로필이 없으면 서버 로그에 위 동기화 명령을 안내합니다.
- Hermes는 활성 `gh` 계정의 토큰을 사용합니다. **Copilot 라이선스가 있는 계정이 git 푸시용 활성 계정과 다르면** 환경 변수 `KIS_COPILOT_GH_USER=<Copilot 계정명>`을 설정하세요. 서버가 해당 계정의 `gh auth token`을 hermes 프로세스에만 전달하며, 활성 계정은 바꾸지 않습니다.
- Windows 한글 콘솔에서는 `PYTHONUTF8=1`, `PYTHONIOENCODING=utf-8`을 권장합니다.

## 4. 디렉터리 구조

- `profiles/<id>/SOUL.md` — 8개 에이전트 역할 정의서(소속·핵심 책임·판단 기준)
- `profiles/staff_prompts.json` — 대시보드에서 수정하는 에이전트별 현재 프롬프트(Hermes 프로필 `SOUL.md`와 동기화)
- `scripts/sync_hermes_profiles.py` — 헤르메스 데스크탑 BOTS를 대시보드 에이전트 8명으로 맞추는 스크립트
- `office/index.html`, `office/core/events.js`, `office/src/app.js`, `office/src/kanban_live.js` — 2층 오피스, 업무 연쇄, 업무 보고·업무 결과물 UI
- `server.js`, `server/providers/copilotCli.js` — Node 서버와 2단계 Copilot 제공자 (`run_office.py`는 동일 기능의 Python 서버)
- `reports/` — 서버가 저장한 통합 업무 보고서(Markdown, git 제외)
- `wiki/`, `templates/` — 이전 증권 5대 본부 시절의 참고 문서(컴플라이언스 기준서, 업무요청서·검수 체크리스트 템플릿)
