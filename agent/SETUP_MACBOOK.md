# 맥북(또는 다른 맥)을 업무 관제실에 연결하는 방법

이 문서는 맥북의 Aside가 읽고 그대로 따라 하도록 쓴 설정 순서다. 사용자는 대시보드 설정 화면의 '맥북 연결 문구 복사'로 이 문서 주소와 열쇠(토큰)를 함께 보낸다.

## 0. 정할 값
- 기기 이름: `macbook` (표시 이름 `맥북`). 사용자가 다른 이름을 주면 그 값.
- Aside 계정 폴더: 이 세션의 계정 폴더(예: `~/.aside/u/0` 또는 `~/.aside/u/1`). `state.db` 가 있는 폴더다.
- 작업 폴더: `<계정 폴더>/automation/aside_dashboard`
- node: `~/.aside/runtime/bin/node` (Aside 런타임). Node 22.5 이상이어야 한다(`node:sqlite` 사용).

## 1. 파일 받기
작업 폴더를 만들고 아래 파일을 받아 같은 이름으로 저장한다.
- https://raw.githubusercontent.com/sharpen2025/aside-dashboard/main/agent/dash.mjs
- https://raw.githubusercontent.com/sharpen2025/aside-dashboard/main/agent/install-launchd.sh
- https://raw.githubusercontent.com/sharpen2025/aside-dashboard/main/agent/ROUTINE.md
- https://raw.githubusercontent.com/sharpen2025/aside-dashboard/main/agent/ROUTINE_PROMPT.md

## 2. 설정 파일
작업 폴더에 `config.json`:
```json
{
 "machine": "macbook",
 "label": "맥북",
 "owner": "sharpen2025",
 "repo": "aside-dashboard-data",
 "branch": "main",
 "asideRoot": "<계정 폴더 절대경로>",
 "tokenFile": "<작업 폴더 절대경로>/token"
}
```
작업 폴더에 `token` 파일을 만들고 사용자가 준 열쇠 한 줄만 넣는다. 권한은 600(`chmod 600 token`). 열쇠는 화면, 답, 기억에 적지 않는다.

## 3. 확인
```
cd <작업 폴더> && ~/.aside/runtime/bin/node dash.mjs check
~/.aside/runtime/bin/node dash.mjs collect
```
`데이터 저장소: sharpen2025/aside-dashboard-data 연결됨` 과 `수집 완료` 가 나오면 된다. 처음 한 번은 지난 기록 전체를 올리느라 1~2분 걸릴 수 있다.

## 4. 업무지시함 확인 자동 작업 만들기
- 이름: `업무지시함 확인 (맥북, 15분마다)`  (이름에 '업무지시함'이 꼭 들어가야 대시보드가 알아본다)
- 주기: `RRULE:FREQ=DAILY;BYHOUR=0,1,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23;BYMINUTE=0,15,30,45` (밤 2~6시는 쉼)
- 알림: 끔
- 지시문: `ROUTINE_PROMPT.md` 의 내용에서 `{기기}`=맥북, `{폴더}`=작업 폴더 절대경로, `{node}`=node 절대경로로 바꾼 것. (`ROUTINE.md` 는 지시가 있을 때 루틴이 읽는 처리 절차라 지시문에 넣지 않는다.)

## 5. 1분마다 자동 갱신 (선택, 사용자가 한 번 실행)
Aside 안에서는 `~/Library/LaunchAgents` 에 쓸 수 없으니, 사용자에게 맥북 터미널에서 아래 한 줄을 실행해 달라고 안내한다.
```
bash "<작업 폴더 절대경로>/install-launchd.sh"
```
끄려면 같은 명령 끝에 ` remove` 를 붙인다. 이걸 하지 않아도 업무지시함 확인 작업이 15분마다 상태를 올린다.

## 6. 끝나고 사용자에게 보고
대시보드 위쪽 '맥북' 표시가 초록색이 됐는지(몇 분 안), 자동 작업 이름과 다음 실행 시각, 터미널 명령을 실행했는지 여부를 짧게 알려 준다.
