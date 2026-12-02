# Render 배포 가이드 (무료 플랜)

KIS AI 가상오피스를 Docker 컨테이너로 Render에 배포합니다. 저장소 루트의 `render.yaml`(Blueprint)이 이 폴더의 `Dockerfile`을 사용합니다.

| 파일 | 역할 |
|---|---|
| `../render.yaml` | Render Blueprint (서비스 정의·환경변수 목록). Render가 루트에서만 찾으므로 루트에 있습니다. |
| `Dockerfile` | Python 3.12 + Hermes CLI(PyPI `hermes-agent==0.19.0`) + 앱 |
| `start.sh` | 시작 시 Hermes 설정과 에이전트 프로필 8개를 만들고 서버를 실행 |
| `hermes-config.yaml` | Hermes 모델 설정 템플릿(Copilot, 기본 모델 `gpt-4.1`) |

## 배포 절차

1. **Blueprint 생성**: <https://dashboard.render.com/blueprint/new?repo=https://github.com/Gayeon6423/kis_office> 를 열고 GitHub 계정(Gayeon6423)으로 Render와 저장소를 연결합니다. 저장소가 private이므로 연결 시 `kis_office` 접근을 허용해야 합니다.
2. **환경변수 입력** (Blueprint 화면에서 입력을 요구합니다)
   - `GH_TOKEN` — Copilot 라이선스가 있는 GitHub 계정의 OAuth 토큰(`gho_...`). 로컬 터미널에서 `gh auth token --user koreainvestment` 로 확인해 붙여 넣습니다. 클래식 PAT(`ghp_`)은 Copilot API가 거부합니다.
   - `KIS_APP_PASSWORD` — 접속 공용 비밀번호.
   - `KIS_ADMIN_PASSWORD` — 자동 생성됩니다. 프롬프트 수정 권한용이며 Render 대시보드 → Environment에서 확인합니다.
3. **Apply** 후 빌드(5~10분)가 끝나면 `https://kis-ai-office-xxxx.onrender.com` 주소가 생깁니다. 접속하면 브라우저가 비밀번호를 묻습니다(사용자 이름은 아무거나, 비밀번호는 `KIS_APP_PASSWORD`).

## 환경변수

| 이름 | 설명 |
|---|---|
| `GH_TOKEN` | Copilot 토큰(필수). **저장소에 커밋하지 마세요.** |
| `KIS_APP_PASSWORD` | 설정하면 모든 화면·API에 Basic 인증을 적용합니다(`/api/health`만 예외). |
| `KIS_ADMIN_PASSWORD` | 시스템 프롬프트 저장 시 필요한 관리자 비밀번호. 비밀번호 보호를 켰는데 이 값이 없으면 프롬프트 수정은 모두 막힙니다. |
| `KIS_COPILOT_MODEL` | 사용할 모델. 기본 `gpt-4.1`(`profiles/workflow_settings.json`의 `models`에도 지정). 계정에서 허용된 모델이어야 합니다(아래 참고). |
| `KIS_AI_CONCURRENCY` | 동시에 실행하는 hermes 프로세스 수(Dockerfile 기본 2). |
| `KIS_WORK_DIR` | 업무 기록 폴더(기본 `/data/work_records`). |

## 무료 플랜 제약

- **기록이 보존되지 않습니다.** 무료 플랜에는 디스크가 없어 재시작·재배포·절전 복귀 시 `work_records/`와 프롬프트 수정 내용이 사라집니다. 필요한 보고서는 화면의 `📄 Word`·`📝 MD` 버튼으로 내려받으세요. 보존이 필요하면 유료 플랜의 Persistent Disk를 `/data`에 연결하세요.
- **15분간 접속이 없으면 절전**하고, 다음 접속 때 깨어나는 데 약 1분이 걸립니다.
- 메모리 512MB. 로컬 512MB 컨테이너에서 8명 전원 업무가 OOM 없이 약 4분에 끝났습니다.

## 모델 선택

회사 계정은 일부 모델 정책이 비활성화되어 있습니다. 확인한 결과 `koreainvestment` 계정은 `claude-sonnet-5`가 비활성이라, 호출이 통과하는 `gpt-4.1`을 기본값으로 했습니다. 다른 모델을 쓰려면 `KIS_COPILOT_MODEL`을 바꾸고 재배포하세요. 모델이 허용되지 않으면 화면에 `AI 서비스 오류: HTTP 400 ...`이 표시됩니다.

## 로컬에서 같은 이미지 테스트

```bash
docker build -f deploy/Dockerfile -t kis-office .
docker run --rm -p 10000:10000 --memory 512m -e PORT=10000 \
  -e GH_TOKEN="$(gh auth token --user <계정>)" -e KIS_APP_PASSWORD=0000 -e KIS_ADMIN_PASSWORD=admin kis-office
```

## 보안 주의

- 접속 비밀번호는 URL을 아는 모든 사람이 공유합니다. 짧은 숫자 비밀번호는 쉽게 추측되므로 가능하면 긴 값을 쓰세요.
- 모든 호출이 하나의 Copilot 계정 사용량을 소모합니다. **실제 고객정보·딜 데이터는 입력하지 마세요(가상 데이터만).**
- 회사 계정의 토큰을 외부 호스팅에 두는 것이 사내 정책에 맞는지 확인하세요.
