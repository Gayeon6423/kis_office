# 부가혜택 · Telegram 봇 & Gateway 설정 가이드

헤르메스 에이전트 X 코덱스로 만드는 AI 가상오피스 · 2026-09-11 정리판

이 문서는 부가혜택 1 「헤르메스 직원 사무실 구축 가이드」의 Telegram 연결 부분과 실습 자료의 게이트웨이 명령을 한 파일로 모은 것입니다. 강의 Part 5(43–52강)와 같이 봅니다. 순서는 봇 만들기 → 프로필에 연결 → 게이트웨이 켜기 → 허용 사용자·방 제한 → 자동 실행 → 예약 보고입니다.

### Telegram 봇을 프로필에 연결하기

목적: 휴대폰에서 각 본부를 따로 호출할 수 있도록 프로필마다 전용 봇을 연결한다.

#### 4-1. BotFather에서 봇 만들기

Telegram에서 `@BotFather`를 열고 본부마다 아래 절차를 반복한다.

1. `/newbot` 입력
2. 화면에 보일 봇 이름 입력
3. `bot`으로 끝나는 고유 username 입력
4. 발급된 토큰은 복사하되 채팅방, 문서, 캡처에 남기지 않기

그룹 대화를 사용할 때는 각 봇에서 그룹 프라이버시 설정도 확인한다.

1. `@BotFather`에서 `/setprivacy` 또는 `/mybots`의 Group Privacy 메뉴로 이동
2. 해당 봇 선택
3. 그룹 메시지를 받아야 하는 수업 구성에서는 privacy를 끄기
4. 이미 그룹에 들어간 봇이라면 그룹에서 제거한 뒤 다시 초대하기

#### 4-2. 프로필별 연결 화면 열기

```bash
hermes gateway setup
hermes -p blog gateway setup
hermes -p cardnews gateway setup
hermes -p shortform gateway setup
```

화면에서 Telegram을 선택하고 각 프로필에 해당하는 봇 토큰을 입력한다. 현재 CLI에는 자동 QR 방식과 BotFather 토큰을 직접 넣는 방식이 표시될 수 있다. 강의에서는 BotFather에서 직접 만든 본부별 봇을 연결한다.

설정 화면에서 묻는 핵심값:

- Telegram bot token: 해당 프로필 전용 토큰
- Allowed user IDs: 봇을 호출할 사람의 숫자형 Telegram 사용자 ID
- Home channel: 크론 결과와 알림을 받을 기본 대화방 ID

확인 방법:

```bash
hermes gateway list
hermes gateway status
hermes -p blog gateway status
hermes -p cardnews gateway status
hermes -p shortform gateway status
```

자주 막히는 지점:

- 여러 프로필에 같은 봇 토큰을 넣는다. 한 토큰을 두 프로필이 동시에 사용하면 충돌하므로 반드시 프로필별로 다른 봇을 만든다.
- BotFather가 준 토큰을 메모 앱이나 수업 자료에 저장한다. 토큰이 노출됐다면 BotFather의 `/revoke`로 즉시 다시 발급한다.
- Allowed user IDs를 Telegram username으로 입력한다. 이 값은 `@이름`이 아니라 숫자형 사용자 ID다.
- 허용 사용자를 빈칸으로 넘긴다. 현재 CLI는 보안상 미허용 사용자를 거절할 수 있으므로 본인 숫자 ID를 반드시 넣는다.


[표] gateway setup 화면 순서 (토큰은 화면에 남기지 않는다) | 자료: 이 가이드

| 순서 | 화면에서 하는 일 | 보이면 성공 |
|---|---|---|
| 1 | `hermes -p blog gateway setup` 실행 | 플랫폼 목록이 뜬다 |
| 2 | Telegram 선택 | 봇 토큰 입력 칸 |
| 3 | BotFather 토큰 붙여넣기(붙여넣은 뒤 화면 지우기) | 다음 질문으로 넘어간다 |
| 4 | Allowed user IDs에 내 숫자 ID | 저장 완료 메시지 |
| 5 | `hermes -p blog gateway status` | running |


## 2부 사무실 돌리기 — 허용 목록, 첫 업무, 상시 운영, 점검
### 그룹방을 허용 목록에 등록하기

목적: 봇이 아무 그룹에서나 반응하지 않고, 수업에서 정한 업무 그룹에서만 호출되도록 제한한다.

먼저 새 Telegram 그룹을 만들고 대표 계정과 본부 봇을 초대한다. 봇에게 한 번 멘션 메시지를 보낸 뒤 로그를 확인한다.

```bash
hermes -p blog logs gateway -n 100
```

허용되지 않은 상태라면 로그에서 다음과 같은 의미의 문장을 찾는다.

```text
Blocked unauthorized user <사용자_ID> in chat <그룹_ID>
```

여기서 `<사용자_ID>`와 `<그룹_ID>`는 실제 숫자로 바꿔 적되, 강의 캡처에는 개인 ID를 가린다. 그룹 ID는 보통 음수이며 큰 그룹에서는 `-100`으로 시작할 수 있다.

프로필의 비밀 설정 파일 위치:

```text
~/.hermes/profiles/blog/.env
```

대표만 봇을 호출하고 지정 그룹에서만 응답하게 하는 기본값:

```bash
TELEGRAM_ALLOWED_USERS=<내_사용자_ID>
TELEGRAM_ALLOWED_CHATS=<업무_그룹_ID>
```

그룹 구성원 누구나 봇을 호출할 수 있게 할 때만 아래 값을 검토한다.

```bash
TELEGRAM_GROUP_ALLOWED_CHATS=<업무_그룹_ID>
```

이 값은 그룹 구성원 전체에 호출 권한을 주는 설정이므로, 대표 1인 운영에서는 기본으로 넣지 않는다.

설정을 바꾼 뒤 해당 프로필 게이트웨이를 다시 시작한다.

```bash
hermes -p blog gateway restart
hermes -p blog gateway status
```

확인 방법:

1. 허용된 대표 계정으로 그룹에서 블로그 봇을 멘션한다.
2. 봇이 답하면 성공이다.
3. 멘션 없이도 모든 대화에 답하게 만들지 말고, 본부 봇은 기본적으로 멘션 호출 방식으로 운영한다.

자주 막히는 지점:

- 봇 프라이버시를 바꾼 뒤 그룹에서 제거·재초대하지 않는다.
- 사용자 ID와 그룹 ID를 뒤바꿔 넣는다.
- `.env`를 수정하고 게이트웨이를 다시 시작하지 않는다.
- `Allowed user IDs`를 빈칸으로 둔 뒤 그룹 허용값만 넣는다. 대표 1인 운영은 사용자 허용과 그룹 제한을 함께 확인한다.
- 로그에 응답 대기만 있고 메시지가 오지 않는다. BotFather privacy, 그룹 재초대, 사용자 허용값 순으로 확인한다.


[표] 그룹에서 첫 호출 | 자료: 이 가이드

| 순서 | 화면에서 하는 일 | 보이면 성공 |
|---|---|---|
| 1 | 그룹에 대표 계정과 봇 초대 | 멤버 목록에 봇 |
| 2 | @봇아이디 지목해 한 줄 지시 | 30초~1분 안에 답 |
| 3 | 답이 없으면 로그 확인 `hermes -p blog logs gateway -n 100` | Blocked unauthorized… 줄이면 허용값 문제 |

### 첫 업무 지시로 본부가 실제로 일하는지 확인하기

목적: 단순 인사 응답이 아니라 확인 질문, 작업, 검수, 결과 보고까지 이어지는지 검증한다.

먼저 터미널에서 모델만 확인한다.

```bash
hermes -p blog -z "블로그 본부의 역할과 첫 업무를 받을 때 확인할 질문을 한 문장으로 말해줘."
```

그다음 Telegram 그룹에서 블로그 봇을 멘션해 아래처럼 지시한다.

```text
이번 주 콘텐츠 주제로 초보 사장님이 AI 직원에게 일을 잘 맡기는 방법을 다뤄줘.
독자는 비개발자 1인 대표야.
목표, 독자, 결과물 형태, 금지 표현, 완료 기준이 빠졌다면 먼저 질문해줘.
```

성공 흐름:

1. 봇이 곧바로 긴 글을 쓰지 않고 빠진 조건을 1–2개 질문한다.
2. 답을 주면 조사, 작성, 검수 순서로 진행한다.
3. 긴 결과물은 파일이나 표로 정리하고, Telegram에는 핵심만 짧게 보고한다.
4. 외부 발행이나 결제가 필요하면 자동 실행하지 않고 승인을 요청한다.

본부별 첫 과제 예시:

- 블로그: 검색 의도와 목차를 먼저 제안한 뒤 1차 초안 만들기
- 카드뉴스: 7장 구성과 첫 장 훅 3안 만들기
- 숏폼: 30초 분량의 첫 3초 훅 5안과 장면표 만들기
- 총괄 운영실: 하나의 캠페인을 세 본부로 나누고 완료 기준 취합하기

확인 방법:

- 답변의 말투와 처리 순서가 해당 프로필의 `SOUL.md`와 맞는다.
- 산출물이 요청한 형식으로 만들어진다.
- 모르는 사실을 만들어내지 않고 추가 자료나 확인 방법을 요청한다.

자주 막히는 지점:

- 요청이 너무 짧아 원하는 결과를 판단할 수 없다. 목표, 독자, 결과물, 금지 사항, 완료 기준 다섯 칸을 채운다.
- 세 본부에 같은 지시를 보내고 같은 결과를 기대한다. 각 본부의 산출물 단위를 분리한다.
- 결과가 마음에 들지 않는데 `SOUL.md`만 계속 늘린다. 회사 공통 기준은 LLM Wiki에, 이번 수정 요청은 Telegram에 둔다.


[표] 첫 업무의 네 장면 | 자료: 이 가이드

| 순서 | 화면에서 하는 일 | 보이면 성공 |
|---|---|---|
| 1 | 지시 한 줄 | 봇이 요청을 한 문장으로 되묻는다 |
| 2 | 확인 답변 | 진행 보고 1–2줄 |
| 3 | (대기) | 결과물 위치 보고 |
| 4 | 대표 확인 | 승인 또는 반려 |

### 게이트웨이를 상시 실행 상태로 만들기

목적: 터미널 창을 닫아도 Telegram 호출창이 계속 본부에 연결되도록 운영 서비스를 설치한다.

기본 프로필:

```bash
hermes gateway install
hermes gateway start
hermes gateway status
```

세 본부 프로필:

```bash
hermes -p blog gateway install
hermes -p blog gateway start
hermes -p cardnews gateway install
hermes -p cardnews gateway start
hermes -p shortform gateway install
hermes -p shortform gateway start
```

전체 확인:

```bash
hermes gateway list
```

무엇이 보이면 성공인가:

- 각 프로필의 게이트웨이 상태가 실행 중으로 표시된다.
- 터미널에서 직접 `gateway run`을 켜지 않아도 Telegram 메시지에 답한다.
- 설정을 바꾼 프로필만 `gateway restart`한 뒤 새 설정이 반영된다.

자주 막히는 지점:

- `gateway start`만 실행하고 서비스를 먼저 설치하지 않는다. 상시 운영은 `install` 후 `start` 순서다.
- 같은 프로필의 백그라운드 서비스가 실행 중인데 `gateway run`을 또 켠다. 중복 실행 대신 `gateway status`를 확인한다.
- 컴퓨터가 완전히 꺼지거나 절전 상태여도 실행될 것으로 생각한다. 로컬 운영은 컴퓨터와 네트워크가 켜져 있어야 한다.
- 설정을 바꿨는데 이전 답이 계속 온다. 해당 프로필에 `gateway restart`를 실행한다.


```text
$ hermes gateway list
Gateways:
  ✓ default (current)   — PID 14217
  ✓ blog                — PID 11386
  ✓ cardnews            — PID 11387
  ✓ shortform           — PID 11388
```
(촬영 환경 실측 — 총괄과 본부 3개가 모두 떠 있는 상태)

### 크론으로 반복 업무를 예약하기

목적: 정해진 시각에 본부가 스스로 점검하고 Telegram으로 보고하게 만든다.

크론은 예약표이고, 실제 실행은 게이트웨이의 스케줄러가 담당한다. 따라서 게이트웨이와 크론을 각각 확인한다.

블로그 본부의 평일 오전 점검 예시:

```bash
hermes -p blog cron create "0 9 * * 1-5" \
  --name "블로그 아침 점검" \
  --deliver telegram:<업무_그룹_ID> \
  "진행 중인 블로그 업무와 막힌 일을 정리한다. 대표 확인이 필요한 항목만 따로 보고한다."
```

등록 확인:

```bash
hermes -p blog cron list
hermes -p blog cron status
```

촬영이나 테스트에서 예약 시각을 기다리지 않고 1회 실행:

```bash
hermes -p blog cron run <job_id>
```

일시정지와 재개:

```bash
hermes -p blog cron pause <job_id>
hermes -p blog cron list --all
hermes -p blog cron resume <job_id>
```

무엇이 보이면 성공인가:

- `cron list`에 이름, 일정, 다음 실행 시각이 보인다.
- `cron status`에서 스케줄러 상태를 확인할 수 있다.
- `cron run` 뒤 다음 스케줄러 틱에 Telegram 그룹으로 결과가 온다.
- 일시정지한 작업은 `cron list --all`에서 정지 상태로 확인된다.

자주 막히는 지점:

- 크론만 등록하고 게이트웨이를 끈다. 예약 실행 담당은 게이트웨이다.
- `<업무_그룹_ID>`를 그대로 복사한다. 실제 음수형 그룹 ID로 바꿔야 한다.
- `pause` 뒤 일반 `cron list`에서 작업이 사라져 삭제된 것으로 오해한다. `cron list --all`로 확인한다.
- 자동 발행, 결제, 고객 개인정보 처리를 바로 예약한다. 첫 크론은 읽기·정리·초안 보고처럼 되돌리기 쉬운 업무로 시작한다.


```text
$ hermes -p blog cron status
✓ Gateway is running — cron jobs will fire automatically
  PID: 11386
  Ticker heartbeat: 5s ago
```
(촬영 환경 실측 — 예약은 게이트웨이가 켜져 있어야 실제로 돈다)

### 최종 점검표

목적: 네 도구의 역할이 섞이지 않고 실제 사무실처럼 연결됐는지 한 번에 확인한다.

- [ ] Hermes: `hermes status`가 오류 없이 실행된다.
- [ ] 프로필: `hermes profile list`에 총괄 운영실과 3개 본부가 보인다.
- [ ] 모델: 각 프로필의 한 문장 테스트가 답한다.
- [ ] `SOUL.md`: 본부별 정체성, 소속 직원, 일하는 순서, 출력 기준, 멈출 일이 적혀 있다.
- [ ] LLM Wiki: 브랜드 톤, 금지 표현, 완료 기준 같은 회사 공통 기준이 별도 문서로 있다.
- [ ] Telegram: 프로필마다 다른 봇 토큰을 쓴다.
- [ ] 허용 사용자: 대표의 숫자형 Telegram ID가 등록돼 있다.
- [ ] 허용 그룹: 업무 그룹 ID가 필요한 프로필에 등록돼 있다.
- [ ] 프라이버시: 설정 변경 후 봇을 그룹에서 제거·재초대했다.
- [ ] 첫 업무: 확인 질문 뒤 결과물을 만든다.
- [ ] 게이트웨이: `install`, `start`, `status`가 순서대로 확인됐다.
- [ ] 크론: `list`, `status`, `run`을 모두 시험했다.
- [ ] 안전: 외부 발행, 결제, 개인정보, 삭제는 대표 승인 전에 멈춘다.

최종 운영 문장:

```text
Telegram에서 호출하고, Hermes가 업무를 나누고, Codex가 파일을 만들며,
LLM Wiki 기준으로 검수하고, 결과는 다시 Telegram으로 보고한다.
```


```text
$ hermes profile list
 Profile     Model        Gateway   Alias
 ◆default    gpt-5.6-sol  running   —
  blog       gpt-5.6-sol  running   blog
  cardnews   gpt-5.6-sol  running   cardnews
  shortform  gpt-5.6-sol  running   shortform
```
(촬영 환경 실측 — 본부 3개를 만든 뒤의 화면)

```text
$ hermes gateway list
Gateways:
  ✓ default (current)   — PID 14217
  ✓ blog                — PID 11386
  ✓ cardnews            — PID 11387
  ✓ shortform           — PID 11388
```
(촬영 환경 실측 — 총괄과 본부 3개가 모두 떠 있는 상태)

### 빠른 문제 해결

| 증상 | 먼저 볼 것 | 다음 조치 |
|---|---|---|
| 프로필이 안 보임 | `hermes profile list` | 철자 확인 후 `profile create` 재검토 |
| 본부 답변이 모두 같음 | 각 프로필의 `SOUL.md` | 대상 경로와 새 대화 여부 확인 |
| Telegram DM 무응답 | Allowed user IDs | 숫자형 사용자 ID 등록 후 재시작 |
| 그룹에서만 무응답 | BotFather privacy, 그룹 재초대 | 로그의 사용자·그룹 ID 확인 |
| 토큰 충돌 | 프로필별 봇 토큰 | BotFather에서 전용 봇 발급 |
| 설정 반영 안 됨 | 해당 프로필 게이트웨이 | `hermes -p <프로필> gateway restart` |
| 크론이 안 옴 | `cron status`, 게이트웨이 상태 | `cron run <job_id>`로 1회 시험 |
| 정지 작업이 사라짐 | `cron list --all` | 상태 확인 후 `cron resume` |

문서 기준 버전: Hermes Agent v0.18.0. 이후 버전에서 화면 문구나 메뉴 순서는 바뀔 수 있으나, 이 문서에 적은 명령은 작성 시점의 로컬 `--help`에서 확인했다.


(이 장의 표가 그 자료다 — 막히면 위 표의 증상 열부터 찾는다)


# 부록. 게이트웨이 실행 명령 모음

## 게이트웨이 실행 명령 모음 (Part 5 실습용)

> 게이트웨이 = 메신저(텔레그램)와 사무실(Hermes) 사이에서 계속 대기하는 프로그램. 켜져 있는 동안만 봇이 말합니다.
> 봇 하나에 게이트웨이 하나. 총괄 1개 + 본부 3개면 터미널 창 4개.
> 명령·옵션은 Hermes v0.18 기준(`hermes gateway --help`, `hermes profile --help`).

### 1. 봇 토큰 넣기 (봇마다 한 번)

가장 확실한 공식 경로는 설정 마법사입니다. 해당 프로필에서 실행하면 텔레그램 항목에서 토큰을 묻습니다.

```bash
## 총괄(기본 프로필)
hermes gateway setup

## 본부 프로필 (blog / cardnews / shortform 중 하나)
hermes -p blog gateway setup
```

토큰은 `TELEGRAM_BOT_TOKEN` 이라는 이름으로 각 프로필의 설정에 저장됩니다. 채팅창에 토큰을 붙여넣지 마세요.

### 2. 게이트웨이 켜기 (창 하나씩)

```bash
## 총괄
hermes gateway run

## 본부 셋 — 각각 새 터미널 창에서
hermes -p blog gateway run
hermes -p cardnews gateway run
hermes -p shortform gateway run
```

- 화면이 영어 경고 몇 줄에서 멈춘 것처럼 보여도 정상입니다. 확인은 `hermes gateway list`로 떠 있는지 보고, 방에서 봇을 지목해 답이 오는지로 합니다.
- 끌 때는 그 창에서 Ctrl+C.

### 3. 컴퓨터를 켜고 로그인하면 자동으로 뜨게 (클립 51)

```bash
hermes gateway install            # 총괄 (macOS: launchd / Windows: 작업 스케줄러 / Linux: systemd)
hermes -p blog gateway install
hermes -p cardnews gateway install
hermes -p shortform gateway install
hermes gateway list               # 네 프로필 전체 확인
hermes gateway status             # 현재 프로필 상세
```

### 4. 안 될 때 (클립 48)

1. BotFather에서 `/setprivacy` → 해당 봇 → Disable 했는지. 했다면 봇을 그룹에서 내보냈다가 다시 초대했는지.
2. 그룹에서는 봇 아이디(@…bot)로 지목했는지 — 표시 이름 지목은 안 들어갑니다.
3. 게이트웨이 창이 살아 있는지 (`hermes gateway status`).
4. 허용 사용자·허용 방 설정에 내 계정과 우리 방이 있는지.

