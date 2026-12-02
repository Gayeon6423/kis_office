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

1. 대표가 업무를 입력하고(또는 `📋 샘플 업무 지시`) 참여를 허용할 직원을 고릅니다(기본 전원). 디지털은 선택 여부와 관계없이 분류와 최종 취합을 맡습니다.
2. 디지털이 지시를 8개 유형 중 하나로 분류하고 대표의 결정 질문을 한 문장으로 정의합니다. 분류에 실패하면 직원 호출을 중단하고 오류를 보여줍니다.
3. [`profiles/workflows.json`](profiles/workflows.json)의 유형별 순서와 선택한 직원의 교집합만 호출합니다. 같은 단계는 병렬, 다른 단계는 순서대로 실행합니다. 관련 직원이 선택되지 않았으면 다시 선택하도록 안내합니다. 화면에 유형·질문·호출 순서·제외 부서와 필요하지만 미선택된 부서를 표시합니다.
4. 직원은 서로의 응답을 보지 않고 Round 1 독립 판단을 작성합니다. 이후 Round 2에서 참여 부서의 판단을 교차 검토하고, 종합금융본부가 대안 2~3개와 추천안을 합성합니다. 미해결 쟁점 Round 3는 설정과 화면 옵션이 모두 켜진 경우에만 실행합니다.
5. 디지털은 결정 질문, 계산 결과, 실제 토론, 대안 합성을 7개 섹션의 HTML 통합 보고서로 정리합니다. **업무 결과물** 카드에서 `📋 내용 복사` · `📄 Word` · `🖨️ PDF`(인쇄 → PDF로 저장) · `🌐 HTML`을 사용할 수 있고, 서버는 `reports/<id>_통합업무보고서.html`로 저장합니다. Round 1/2/3 교환은 접이식 토론 기록과 활동 로그에 표시됩니다.

Copilot 호출이 실패하면 템플릿을 보고서로 대체하지 않습니다. 화면에 실패 부서·단계와 오류, 재시도 버튼이 표시됩니다. 미응답 부서는 보고서에 명시하며, 종합금융본부 허브 합성이 실패하거나 선택되지 않은 경우 완성된 것처럼 보고서를 만들지 않습니다. RMSC 승인 전 기표, 미공개 딜 외부 공유, 고객 식별정보 입력 등은 외부 AI 호출 전에 차단합니다.

### 계산과 설정
- 금액·기간·금리차 등 입력이 필요하면 지시 입력창의 **정량 계산 입력**에 숫자만 담은 JSON을 넣습니다. 예: `{"rateDifferenceBps":25,"fundingAmountKrw":10000000000,"periodDays":365}`. 계산기는 조달비용 증가분·운용 스프레드·단순 NCR 영향·LTV·DSCR·셀다운 손익을 산출합니다.
- 조달·금리 유형에 필수 입력값이 없으면 `profiles/workflow_settings.json`의 예시 가정을 사용하고, 계산 결과에 실제 업무 수치가 아닌 예시임을 표시합니다. 기타 계산에 값이 부족하면 임의 계산하지 않고 미확인으로 둡니다.
- 같은 설정 파일에서 `maxParticipants`, Round 1/2/선택 Round 3, 판단·검토·합성·요약 모델을 조정합니다. Round 3는 기본 비활성화이며, 화면 체크와 설정의 `round3Enabled`가 모두 켜져야 합니다.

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
- 대시보드의 8개 에이전트(`digital`, `ibpf`, `comprehensive`, `wholesale`, `retail`, `risk`, `legal`, `postmgmt`)는 **같은 이름의 Hermes 프로필 = 헤르메스 데스크탑 BOTS**입니다. 서버는 디지털 분류 후 관련 부서를 워크플로 순서로 호출하고, 통합 보고서는 `hermes -p digital` 이 작성합니다.
- 역할 정의·판단 기준은 각 프로필의 `SOUL.md`(= 대시보드의 시스템 프롬프트)가 담고 있어서, 데스크탑에서 같은 봇에게 같은 요청을 보낸 것과 동일하게 동작합니다. 대시보드에서 프롬프트를 저장하면 `~/.hermes/profiles/<id>/SOUL.md`에도 즉시 반영됩니다.
- **최초 1회(또는 프로필이 사라졌을 때)** 아래 명령으로 데스크탑 BOTS를 대시보드 기준으로 맞춥니다. 과거 버전 봇(정가연·이수 등)을 삭제하고, 8개 프로필을 만들고, `SOUL.md`·아바타·표시 이름을 동기화합니다. 몇 번 실행해도 결과가 같습니다.
  ```bash
  .venv/bin/python scripts/sync_hermes_profiles.py   # 또는 npm run sync-profiles
  ```
- 각 Hermes 호출은 기본 120초 제한이며 실패 시 1초, 2초를 기다린 뒤 최대 두 번 재시도합니다(최대 세 번 호출). `KIS_AI_TIMEOUT_SECONDS`로 기본 제한을, 예를 들어 `KIS_AI_TIMEOUT_RISK_SECONDS`로 부서별 제한을 초 단위로 설정할 수 있습니다.
- `KIS_AI_DEBUG=1`로 서버를 실행하면 각 시도에 대한 업무 프롬프트, 프로필 SOUL, 원본 응답, 소요 시간과 Hermes `--usage-file`의 토큰 수를 서버 콘솔에 기록합니다. 시간 초과 등으로 사용량 파일을 받지 못하면 원인을 출력하고 토큰 수는 `null`로 표시합니다. **로그에 지시와 민감한 내용이 그대로 포함되므로 가상 데이터에만 사용하고 안전하게 관리하세요.**
- Hermes는 활성 `gh` 계정의 토큰을 사용합니다. **Copilot 라이선스가 있는 계정이 git 푸시용 활성 계정과 다르면** 환경 변수 `KIS_COPILOT_GH_USER=<Copilot 계정명>`을 설정하세요. 서버가 해당 계정의 `gh auth token`을 hermes 프로세스에만 전달하며, 활성 계정은 바꾸지 않습니다.
- Windows 한글 콘솔에서는 `PYTHONUTF8=1`, `PYTHONIOENCODING=utf-8`을 권장합니다.

## 4. 디렉터리 구조

- `profiles/<id>/SOUL.md` — 8개 에이전트 역할 정의서(소속·핵심 책임·판단 기준)
- `profiles/staff_prompts.json` — 대시보드에서 수정하는 에이전트별 현재 프롬프트(Hermes 프로필 `SOUL.md`와 동기화)
- `scripts/sync_hermes_profiles.py` — 헤르메스 데스크탑 BOTS를 대시보드 에이전트 8명으로 맞추는 스크립트
- `office/index.html`, `office/core/events.js`, `office/src/app.js`, `office/src/kanban_live.js` — 2층 오피스, 업무 연쇄, 업무 보고·업무 결과물 UI
- `server.js`, `server/providers/copilotCli.js`, `run_office.py` — 같은 워크플로·검증 계약을 구현한 Node/Python 서버
- `server/financeTools.js`, `finance_tools.py` — 서로 동일한 결정론적 재무 계산
- `profiles/workflows.json`, `profiles/workflow_settings.json` — 업무 분류별 워크플로와 라운드·모델·참여인원 설정
- `reports/` — 서버가 저장한 통합 업무 보고서(HTML, git 제외)
- `wiki/`, `templates/` — 이전 증권 5대 본부 시절의 참고 문서(컴플라이언스 기준서, 업무요청서·검수 체크리스트 템플릿)
