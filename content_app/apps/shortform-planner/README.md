# 숏폼 플래너

```bash
cd fastcampus/apps/shortform-planner
node server.js
```

브라우저에서 `http://localhost:8789`을 열고 텍스트 생성 모델을 선택합니다.

- Claude API — 설정의 Claude API 키 또는 서버 환경변수 사용
- Gemini API — 설정의 Gemini API 키 또는 서버 환경변수 사용
- 로컬 Codex CLI — 로그인된 `codex` CLI와 ChatGPT 구독 쿼터 사용, API 키 불필요

스토리보드 완성 후 `장면 이미지 생성`을 누르면 서버가 로그인된 로컬 `codex` CLI의 `$imagegen`을 호출합니다. 별도 이미지 API 키를 전송하지 않으며 ChatGPT 구독 이미지 생성 쿼터를 사용합니다. 생성 이미지는 `public/generated/` 아래에 로컬 저장되고 Git 추적에서 제외됩니다. 직접 업로드한 이미지는 기존과 같이 브라우저 안에서만 사용됩니다.
