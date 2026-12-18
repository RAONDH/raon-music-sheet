# RAON music sheet — 작업 규칙

## 사용설명서 동시 업데이트 (필수)
앱 기능을 추가·변경·삭제해서 배포할 때마다, 같은 작업 안에서 사용설명서도 함께 고쳐서 push한다.

- 사용설명서 저장소: https://github.com/RAONDH/raon-music-sheet-guide (로컬: `~/Documents/raon-music-sheet-guide`, `index.html` 한 파일)
- 바뀐 기능의 설명, 목차, 권한 표(`#roles`), 자주 묻는 질문을 실제 동작에 맞게 고친다.
- 맨 위·맨 아래 "앱 바로가기"와 "곡은 계속 업데이트됩니다" 공지는 유지하고, 안내서의 "기준 날짜"를 배포한 날로 바꾼다.
- 앱 저장소 push와 사용설명서 저장소 push를 둘 다 마쳐야 작업이 끝난 것이다.

## 배포
- main에 push하면 Vercel이 자동 배포한다 (화면 `frontend/`, 서버는 `frontend/api/index.js` → `backend/app.js`).
- 운영 환경 변수 `MONGO_URI`, `JWT_SECRET`은 사람이 직접 넣는 값이다. 대신 입력하지 않는다.

## 기존 기능은 항상 유지
- 고치거나 기능을 넣은 뒤, 배포(main에 push) 전에 반드시 `cd tests && npm install && npm test` 를 돌려 모두 통과해야 한다.
- 버그를 고치면 그 버그를 다시 잡는 점검을 `tests/run.cjs` 에 하나 더한다. 새 기능에는 그 기능의 점검도 함께 넣는다.
- 기존 기능을 빼거나 동작을 바꿀 때는 먼저 여쭙는다.
- 점검은 실제 자료와 실제 앱을 건드리지 않는다. 메모리 DB와 빈 포트로 시험 서버를 띄운다.
- `tests/` 는 따로 설치한다(백엔드 package.json 에 넣으면 Vercel 배포가 메모리 DB 프로그램까지 받는다).
