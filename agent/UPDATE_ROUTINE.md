# 업무지시함 확인 루틴을 최신 지시문으로 바꾸는 방법

이 문서는 각 컴퓨터의 Aside가 읽고 그대로 따라 하도록 쓴 순서다. (2026-12-12, 사용자 요청 "루틴 업데이트")

1. 이 컴퓨터의 작업 폴더(<계정 폴더>/automation/aside_dashboard, config.json 과 dash.mjs 가 있는 곳)를 찾는다.
2. 아래 두 파일을 받아 작업 폴더에 같은 이름으로 저장한다. dash.mjs 는 임시 .mjs 사본으로 node --check 통과를 확인한 뒤 바꾸고, 기존 것은 dash.mjs.prev 로 남긴다. config.json 과 token 은 건드리지 않는다.
   - https://raw.githubusercontent.com/sharpen2025/aside-dashboard/main/agent/dash.mjs
   - https://raw.githubusercontent.com/sharpen2025/aside-dashboard/main/agent/ROUTINE.md
3. 이름에 '업무지시함 확인'이 들어간 이 컴퓨터의 루틴을 찾는다. 바꾸기 전 설정(이름, 주기, 모델, 지시문)을 작업 폴더의 routine_prompt.bak_<날짜>.txt 에 적어 둔다.
4. 그 루틴의 지시문만 아래 문서 내용으로 바꾼다. {기기}는 이 컴퓨터 표시 이름(맥북 등), {폴더}는 작업 폴더 절대경로, {node}는 기존 지시문에 있던 node 절대경로. 이름, 주기, 모델, 권한, 알림 설정은 그대로 둔다.
   https://raw.githubusercontent.com/sharpen2025/aside-dashboard/main/agent/ROUTINE_PROMPT.md
5. 작업 폴더에서 node dash.mjs check 를 실행해 확인하고, 사용자에게 한국어로 짧게 보고한다(바꾼 루틴 이름과 ID, 다음 실행 시각, dash.mjs 버전).
