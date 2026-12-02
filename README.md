# KIS AI 가상오피스 (KIS AI Office)

한국투자증권(KIS) 종합금융 업무를 **8개 AI 에이전트**가 나눠서 처리하는 가상 오피스입니다. 대표가 업무를 지시하면 에이전트들이 각자의 역할 정의서(소속·핵심 책임·판단 기준)에 따라 작업 산출물을 만들고, **AI 총괄 매니저가 그 답변을 모아 하나의 통합 업무 보고서**를 작성합니다. 모든 생성은 GitHub Copilot(Hermes provider `copilot`)을 사용합니다.

## 1. AI 에이전트 8인

화면 표기는 `이름 (직책)` 형식입니다. 에이전트 id는 Hermes 프로필명·`profiles/<id>/` 폴더명과 같습니다.

| 층 | id | 에이전트 | 소속 | 한 줄 역할 |
|---|---|---|---|---|
| 2F | `project_manager` | AI 총괄 매니저 (업무 총괄·보고서 작성) | AI 오피스 총괄 | 지시 분류·결정 질문 정리, 필요한 에이전트에게 전달, 답변 취합 후 최종 보고서 작성 |
| 2F | `ibpf` | IB·PF (딜 소싱 매니저) | IB그룹 + 부동산금융(PF)그룹 + 글로벌사업부 | 4개 자산군 딜 카드 작성, 구조·트랜치 설계, 심사 자료 제공 |
| 2F | `comprehensive` | 종합금융본부 (투자운용 리드 · 허브) | 기업금융·글로벌투자·대체투자·자산분석·IMA투자 운용부 | 딜 1차 스크리닝, 조달-운용 계획, 포트폴리오 전략, 투자운용협의체 주관 |
| 2F | `wholesale` | 홀세일 (기관 조달·세일즈 매니저) | 법인·기관 영업 | 기관 자금 유치, 시장 금리·수급 정리, 셀다운·Exit |
| 1F | `retail` | 리테일(PB) (리테일 조달 매니저) | PB·WM | 발행어음·IMA 금리 비교, 상품 믹스 제안, 고객용 리포트·VOC |
| 1F | `risk` | 심사·리스크관리부 (심사·한도 매니저) | 심사부/글로벌심사부 + 리스크관리부 | 심사 쟁점, NCR 한도·자산군 가이드라인, 유동성 점검 |
| 1F | `legal` | 법무지원부 (법무·컴플라이언스 매니저) | 법무지원부/해외법무지원부 + 준법감시 | 계약 쟁점·승인조건 대조표, 설명의무 검수, 이해상충·정보교류 차단 |
| 1F | `postmgmt` | 투자·재무관리부 (사후관리·재무 매니저) | 투자관리부 + 재무관리부 + 결제업무부 | 기표·인출, 사후 모니터링, 충당금·손상, 상환 자금 |

각 에이전트의 전체 정의서는 [`profiles/<id>/SOUL.md`](profiles) 입니다. 대시보드 우측의 **시스템 프롬프트** 편집기에서 수정하면 `profiles/staff_prompts.json`에 저장되고, **다음 업무부터 AI 프롬프트에 그대로 반영**됩니다(`↺ 기본값 복원`은 `SOUL.md`로 되돌림).

## 2. 업무가 처리되는 흐름

1. 대표가 업무를 입력하고 업무를 맡길 직원을 고릅니다(기본 전원). AI 총괄 매니저는 분류와 최종 보고서 작성을 맡습니다.
2. AI 총괄 매니저가 지시를 유형으로 분류하고 대표의 결정 질문을 정리합니다. 분류 응답을 읽지 못해도 실패하지 않고 `일반 업무`로 진행합니다.
3. [`profiles/workflows.json`](profiles/workflows.json)의 유형별 순서에 따라 선택한 직원을 호출하고, 워크플로에 없는 선택 직원도 마지막에 호출합니다. 같은 단계는 병렬, 다른 단계는 순서대로 실행합니다. 선택 인원이 `maxParticipants`를 넘으면 오류를 표시합니다.
4. 직원은 **자유 형식 마크다운**으로 답합니다(JSON 형식 검증 없음). 직원이 2명 이상이면 서로의 답을 읽고 동의·반박·최종 입장을 쓰는 상호 검토를 하고, 종합금융본부가 답했다면 대안 2~3개와 추천안을 합성합니다. 추가 토론(Round 3)은 제거되었습니다.
5. AI 총괄 매니저가 직원 답변을 취합해 마크다운 보고서를 쓰고, 보고서 맨 앞에 대표의 업무 지시(와 첨부 파일명)를 넣은 뒤 서버가 화면용 HTML과 Word(.docx) 파일로 변환합니다. **업무 결과물** 카드에서 `📋 내용 복사`(마크다운) · `📄 Word`(서버에 저장된 .docx) · `🖨️ PDF` · `🌐 HTML` · `📝 MD`를 사용할 수 있습니다.

프로세스 오류·시간 초과·빈 응답은 1초, 2초 간격으로 최대 2회 재시도합니다. 응답 형식은 검증하지 않으므로 형식 오류로 실패하지 않습니다. 직원이 끝내 응답하지 못하면 오류와 재시도 버튼을 표시하고 보고서에 `미응답`으로 명시합니다. AI 총괄 매니저 호출이 끝내 실패하면 직원 답변 원문을 모은 **취합본**(AI 보고서가 아님을 표시)을 만들고 재시도 버튼을 함께 보여줍니다. 가드레일은 답변을 막지 않고, 개인정보·RMSC 승인 전 기표·외부 공유 등이 감지되면 참고 주의사항으로 프롬프트와 기록에 포함합니다.

### 업무 기록 저장
업무 1건마다 `work_records/<업무ID>/` 폴더(git 제외, `KIS_WORK_DIR`로 변경 가능)가 만들어져 서버를 재시작해도 남습니다.
- `업무요청_및_직원답변.md` — 업무 요청, 분류, 직원 답변, 상호 검토, 대안 합성, 참고 계산·주의사항
- `최종보고서.md` · `최종보고서.docx` — AI 총괄 매니저의 최종 보고서(맨 앞에 업무 지시 포함). Word 파일은 `report_docx.py`(python-docx)로 만듭니다.

화면의 업무 목록은 새로고침하면 초기화되며, 지난 기록은 위 폴더에서 확인합니다.

업무 보고의 실시간 상태는 실제 서버 호출의 시작·종료를 기준으로 표시합니다. 부서별 대기 시간은 접수부터 최초 호출까지, 작업 시간은 각 호출의 누적 경과 시간이며 예상 완료 시간은 아닙니다. 실제 호출 중인 직원만 컴퓨터가 켜집니다. 진행 중에도 다음 지시를 입력할 수 있지만 현재 업무가 끝나야 새 업무를 제출할 수 있습니다.

### 업무 참고 파일
- 업무 지시와 함께 PDF(텍스트형), Excel(`.xlsx`), CSV, HTML, 이미지(PNG/JPEG/WebP/TIFF/BMP), TXT, Word(`.docx`)를 최대 5개 첨부할 수 있습니다. 구형 `.xls`, `.doc` 파일은 XLSX/DOCX로 변환해 주세요.
- 파일당 3MB, 전체 6MB, 추출 텍스트 합계 20,000자까지 지원합니다. 엑셀은 시트당 최대 10,000행·100열이며 수식은 계산하지 않고 수식 자체를 전달합니다. Word의 본문·표 텍스트를 읽으며 문서에 삽입된 이미지나 차트는 분석하지 않습니다. 암호화 PDF, 스캔 PDF, 텍스트가 없는 이미지 등 읽지 못한 파일은 오류를 표시합니다. 이미지의 문자는 macOS Vision으로 로컬 인식하며 이미지 자체의 도형·사진 내용은 분석하지 않습니다.
- 파일 내용은 로컬에서 텍스트로 추출한 후 분류·판단·보고를 위해 Hermes/Copilot에 전송됩니다. 자동 가드레일은 개인정보나 비공개 정보를 완벽히 탐지하지 못하므로 **실제 고객정보와 실제 딜 데이터는 첨부하지 마세요.** Node 서버 사용 시에도 Python `.venv`와 `requirements.txt` 설치가 필요합니다.
- `전체 8명`, `1F`, `2F` 버튼을 다시 누르면 해당 선택을 취소합니다. 직원을 모두 취소하면 업무를 시작할 수 없습니다.

### 계산과 설정
- 금액·기간·금리차 등은 업무 지시에서 명시할 수 있습니다. 계산기는 인식한 입력값을 바탕으로 조달비용 증가분·운용 스프레드·단순 NCR 영향·LTV·DSCR·셀다운 손익을 산출합니다. 모든 숫자를 자동 인식하는 것은 아니므로 보고서의 계산식과 가정을 확인하세요.
- 조달·금리 유형에 필수 입력값이 없으면 `profiles/workflow_settings.json`의 예시 가정을 사용하고, 계산 결과에 실제 업무 수치가 아닌 예시임을 표시합니다. 기타 계산에 값이 부족하면 임의 계산하지 않고 미확인으로 둡니다.
- 같은 설정 파일에서 `maxParticipants`, 상호 검토 여부(`rounds.review`), 판단·검토·합성·요약 모델을 조정합니다.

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

- `?live=1` 파라미터로 열면 `kanban_status.js`의 Hermes 칸반 상태를 5초마다 읽어 인계 애니메이션을 표시합니다. 칸반 assignee는 에이전트 id(`project_manager`, `ibpf`, `comprehensive`, `wholesale`, `retail`, `risk`, `legal`, `postmgmt`)를 씁니다.

### GitHub Copilot 연결 (Hermes) · 헤르메스 데스크탑과 동일 동작
- 대시보드의 8개 에이전트(`project_manager`, `ibpf`, `comprehensive`, `wholesale`, `retail`, `risk`, `legal`, `postmgmt`)는 **같은 이름의 Hermes 프로필 = 헤르메스 데스크탑 BOTS**입니다. 서버는 AI 총괄 매니저 분류 후 선택된 부서를 워크플로 순서로 호출하고, 통합 보고서는 `hermes -p project_manager` 이 작성합니다.
- 역할 정의·판단 기준은 각 프로필의 `SOUL.md`(= 대시보드의 시스템 프롬프트)가 담고 있어서, 데스크탑에서 같은 봇에게 같은 요청을 보낸 것과 동일하게 동작합니다. 대시보드에서 프롬프트를 저장하면 `~/.hermes/profiles/<id>/SOUL.md`에도 즉시 반영됩니다.
- **최초 1회(또는 프로필이 사라졌을 때)** 아래 명령으로 데스크탑 BOTS를 대시보드 기준으로 맞춥니다. 과거 버전 봇(정가연·이수 등)을 삭제하고, 8개 프로필을 만들고, `SOUL.md`·아바타·표시 이름을 동기화합니다. 몇 번 실행해도 결과가 같습니다.
  ```bash
  .venv/bin/python scripts/sync_hermes_profiles.py   # 또는 npm run sync-profiles
  ```
- 각 Hermes 호출은 기본 120초 제한이며 실패 시 1초, 2초를 기다린 뒤 최대 두 번 재시도합니다(최대 세 번 호출). `KIS_AI_TIMEOUT_SECONDS`로 기본 제한을, 예를 들어 `KIS_AI_TIMEOUT_RISK_SECONDS`로 부서별 제한을 초 단위로 설정할 수 있습니다.
- `KIS_AI_DEBUG=1`로 서버를 실행하면 각 시도에 대한 업무 프롬프트, 프로필 SOUL, 원본 응답, 소요 시간과 Hermes `--usage-file`의 토큰 수를 서버 콘솔에 기록합니다. 시간 초과 등으로 사용량 파일을 받지 못하면 원인을 출력하고 토큰 수는 `null`로 표시합니다. **로그에 지시와 민감한 내용이 그대로 포함되므로 가상 데이터에만 사용하고 안전하게 관리하세요.**
- Hermes는 활성 `gh` 계정의 토큰을 사용합니다. **Copilot 라이선스가 있는 계정이 git 푸시용 활성 계정과 다르면** 환경 변수 `KIS_COPILOT_GH_USER=<Copilot 계정명>`을 설정하세요. 서버가 해당 계정의 `gh auth token`을 hermes 프로세스에만 전달하며, 활성 계정은 바꾸지 않습니다.
- Windows 한글 콘솔에서는 `PYTHONUTF8=1`, `PYTHONIOENCODING=utf-8`을 권장합니다.

## 4. 배포 (Render)

`deploy/` 폴더와 루트의 `render.yaml`로 Docker 배포를 지원합니다. 공용 비밀번호(`KIS_APP_PASSWORD`)와 프롬프트 수정용 관리자 비밀번호(`KIS_ADMIN_PASSWORD`)를 사용하며, 절차와 무료 플랜 제약은 [`deploy/README.md`](deploy/README.md)를 참고하세요. 배포에는 Python 서버(`run_office.py`)를 사용합니다.

## 5. 디렉터리 구조

- `profiles/<id>/SOUL.md` — 8개 에이전트 역할 정의서(소속·핵심 책임·판단 기준)
- `profiles/staff_prompts.json` — 대시보드에서 수정하는 에이전트별 현재 프롬프트(Hermes 프로필 `SOUL.md`와 동기화)
- `scripts/sync_hermes_profiles.py` — 헤르메스 데스크탑 BOTS를 대시보드 에이전트 8명으로 맞추는 스크립트
- `office/index.html`, `office/core/events.js`, `office/src/app.js`, `office/src/kanban_live.js` — 2층 오피스, 업무 연쇄, 업무 보고·업무 결과물 UI
- `server.js`, `server/providers/copilotCli.js`, `run_office.py` — 같은 워크플로·검증 계약을 구현한 Node/Python 서버
- `server/financeTools.js`, `finance_tools.py` — 서로 동일한 결정론적 재무 계산
- `profiles/workflows.json`, `profiles/workflow_settings.json` — 업무 분류별 워크플로와 라운드·모델·참여인원 설정
- `work_records/` — 업무별 요청·직원 답변(md)과 최종 보고서(md·html) 기록(git 제외)
- `wiki/`, `templates/` — 이전 증권 5대 본부 시절의 참고 문서(컴플라이언스 기준서, 업무요청서·검수 체크리스트 템플릿)
