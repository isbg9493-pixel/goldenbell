# CLAUDE.md — 도전! 역사 골든벨 (Firebase + GitHub Pages 판)

5학년 2학기 사회(역사) **반 전체 골든벨**. 선생님 화면(TV·전자칠판) + 학생 아이패드.
원래 Google Apps Script + 구글 시트 웹앱이던 것을 2026-12에 이 저장소로 옮겼다. 화면·효과음·애니메이션은 원본과 같다.

## 1. 한눈에 보기

| 파일 | 하는 일 |
|---|---|
| `index.html` + `js/student.js` + `css/student.css` | 학생 화면 (QR → `?r=방코드`) |
| `host.html` + `js/host.js` + `css/host.css` | 진행(교사) 화면. 교사 비밀번호로 입장 |
| `setup.html` + `js/setup.js` + `css/setup.css` | 다른 학교 선생님용 Firebase 연결 안내 |
| `js/fb.js` | Firebase 연결(모듈). 다른 파일은 SDK 대신 `window.FB`만 쓴다 |
| `js/fx.js` | 공통: 종 그림, 효과음(SFX), 꽃가루(FX), esc/store/toast/arr, 팀 순위 계산 |
| `js/bank.js` | 문제은행: 불러오기·채점·범위 나무·출제 고르기 (진행 화면만) |
| `js/config.js` | `DEFAULT_FB` 연결 코드 (비밀 아님) |
| `data/questions.js` | 기본 문제 257개 (원래 [문제은행] 시트 18열 그대로) |
| `database.rules.json` | 보안 규칙 — setup.html이 이 파일을 그대로 복사해 준다 |
| `tools/tsv2js.py` | 시트 TSV → `data/questions.js` 변환·덧붙이기 |

빌드 도구 없음. 파일을 고치고 푸시하면 GitHub Pages에 그대로 올라간다.
**GitHub Pages는 파일을 최대 10분 캐시한다** → js/css/data를 고치면 세 html의 `?v=날짜+글자` 값을 모두 함께 올린다(예 `20261205b` → `20261205c`).

## 2. 상태 흐름 (`rooms/{방}/live/status`)

```
lobby ──시작──▶ ready ──첫 문제──▶ question ──정답 공개──▶ reveal ──다음──▶ question … ──마지막──▶ final
  ▲                                                                                     │
  └──────────────────────────────── 새 게임(hostNewGame) ◀──────────────────────────────┘

팀전: lobby ─배치고사─▶ ready(phase=placement) ▶ question/reveal … ▶ teams(팀 발표·리더가 팀 이름) ─확정─▶ lobby(phase=main) ─시작─▶ …
```
- `question`: `startAt`(3초 카운트다운 뒤) ~ `deadline`. 학생 답은 마감 1.5초 뒤까지 규칙이 받아 준다. 자동 공개는 마감 1.7초 뒤.
- 원본의 서버 함수(hostNext, hostReveal …)는 `host.js`의 `OPS`가 그대로 이름을 이어받았다. **진행 기기가 계산하고 Firebase에 쓴다.**

## 3. Firebase 데이터 구조

```
secret/pin                       교사 비밀번호 (아무도 못 읽음)
hosts/{uid}                      이 기기가 입력한 비밀번호 → 규칙이 secret/pin과 비교해 '교사'로 인정
bank/custom/{ID}                 진행 화면 [+ 문제 추가]로 넣은 문제 (교사만)
bank/alts/{문제ID}               [정답 인정]에서 '다음부터도 인정'한 답 (쉼표 구분)
roomMeta/{방4자리}               {name, created, games, used, last}   목록은 교사만, 한 방은 누구나 읽기
rooms/{방}/live                  진행 상태 (학생이 보는 것. 정답은 공개 뒤 rv에만)
rooms/{방}/roster/{uid}          {n:이름, j:입장시각}   ← 학생이 자기 것만 씀
rooms/{방}/stats/{uid}           {alive, out, ok, sc, pl, t}   (교사만 씀)
rooms/{방}/answers/{ik}/{uid}    {a:답, at}   ← 학생이 자기 것만, 문제 시간 안에만
rooms/{방}/pick/{uid}            팀 고르기 (teamJoin이 켜진 대기실에서만)
rooms/{방}/tname/{팀}            팀 이름 (그 팀 리더만) → 진행 화면이 live/teams로 옮기고 지움
rooms/{방}/kicked/{uid}          내보낸 학생 (새 게임 때 지워짐)
used/{방}/{문제ID}               출제기록 (중복방지)
results/{방}/{게임번호}           결과기록 {date, mode, teamMode, total, rows{uid:{n,ok,sc,alive,out,team}}, standings}
```
- `live/ik`는 `live/idx`의 **문자열** 복사본 (규칙에서 경로 키와 비교하려고). idx를 바꿀 땐 ik도 같이.
- Firebase는 배열을 객체로 돌려주거나 빈 배열을 지운다 → 읽을 때 항상 `arr()`로 감싼다.
- 점수: 하 1 · 중 2 · 상 3 (`PTS`). 팀 점수 = 팀원 점수 평균(소수 첫째 자리).

## 4. 문제 추가하는 법

**Claude에게 부탁받으면**: `data/questions.js`의 `window.QBANK` 배열 맨 끝에 같은 모양(18칸 배열)으로 줄을 추가하고 커밋한다.
- 열: `ID 소단원 차시 배움주제 난이도 유형 문제 보기1~4 정답 인정답안 해설 쪽 사용 과목 분류`
- ID: `소단원-번호` (그 소단원의 가장 큰 번호 + 1, 세 자리). **기존 ID와 겹치면 뒤엣것이 무시된다.**
- 난이도 `하/중/상`, 유형 `단답/OX/객관식`. 정답: 단답=글자, OX=`O`/`X`, 객관식=`1~4` 번호. 인정답안은 쉼표 구분(단답만).
- 차시는 기존 이름과 글자까지 똑같이(예 `① 구석기`) — 다르면 범위 고르기에 새 차시로 따로 생긴다.
- 사용 칸 `N` = 지우지 않고 출제에서 빼기. 과목 기본 `사회`, 분류 `역사퀴즈`.
- 추가 뒤 확인: `node -e` 로 Bank.load가 bad 0인지 (아래 5번 검증).

**선생님이 시트에서 여러 개를 한꺼번에**: 시트에서 TSV로 받아 `python3 tools/tsv2js.py 파일.tsv --append`.
**수업 중에**: 진행 화면 [+ 문제 추가] → Firebase `bank/custom`에 저장(그 Firebase에서만 보임).

## 5. 고칠 때 지킬 것

- 코드 응답은 **전체 파일**로. 주석은 한국어로 "무엇을, 왜".
- 화면 문구는 존댓말(학생·교사 모두), 초등 5학년이 읽을 수 있게.
- 학생 화면은 문제은행(`data/questions.js`)을 **불러오지 않는다**. 정답은 공개 때 `live/rv`로만 간다.
- 새 Firebase 경로를 만들면 `database.rules.json`도 함께 고친다. 규칙은 setup.html이 그대로 복사해 주니 따로 사본을 만들지 않는다.
- 규칙에서 숫자+문자 비교 금지(`live/ik`처럼 문자열 필드를 따로 둔다).
- Firebase SDK가 거부하는 것: 빈 경로 `''`(최상위는 fb.js가 처리), 한 `update` 안에서 겹치는 경로(`live/teams`와 `live/teams/t1/leader` 동시에), `undefined` 값, 키에 `. # $ [ ] /`. sim.test.js의 가짜 FB도 같은 걸 거부하니 시험으로 잡힌다.
- 원본에 있던 기능을 빼지 않는다: 개인전(탈락제/점수제)·팀전(배치고사·자동편성·리더 팀 이름·다시 섞기·팀 고르기 입장)·패자부활·정답 인정·강퇴·모두 틀리면 살리기·자동 공개·중복방지·이미 낸 문제로 채우기.

### 검증 (푸시 전)
1. `node --check js/*.js` + 규칙 JSON 파싱
2. `node tools/sim.test.js` (먼저 `npm i jsdom`, 커밋하지 말 것) — jsdom 시뮬레이션: 가짜 FB로 진행 1 + 학생 3을 붙여 개인전·팀전·강퇴·문제 추가·방 삭제까지 돌려 오류 0 확인
3. 문제 추가 뒤 `Bank.load()` → `bad: 0`

## 6. 엣지케이스 (이미 처리됨)
- 게임 중 늦게 들어온 학생(탈락제): 관전(out=-1), 연습으로 풀 수 있고 결과엔 안 들어감
- 같은 이름: `(2)`, `(3)` 붙임 / 새로고침·화면 꺼짐: 같은 기기 uid라 그대로 이어짐
- 마감 뒤 제출: 규칙이 거절 → "시간이 끝나서 못 냈어요"
- 모두 틀림 + 옵션 켬: 아무도 탈락 안 함 / 문제은행에서 지워진 문제: 건너뜀
- 진행 화면 새로고침: Firebase 상태에서 그대로 복구(진행 중 문제·타이머 포함)
- 방 삭제: 학생 화면 "방이 닫혔어요" / 강퇴: 새 게임 전까지 재입장 불가

## 7. 알려진 한계
- 저장소가 공개라 `data/questions.js`(정답 포함)를 누구나 볼 수 있다. 초등 수업용으로는 감수.
- 교사 비밀번호는 기기에서 여러 번 시도해 볼 수 있다(속도 제한 없음). 4자리 숫자보다 긴 비밀번호 권장.

## 8. 배포
GitHub Pages: Settings → Pages → Deploy from a branch → `main` / `(root)`.
주소: `https://isbg9493-pixel.github.io/goldenbell/` (학생) · `…/host.html` (진행) · `…/setup.html` (연결 안내)
내 Firebase 연결 코드를 `js/config.js`의 `DEFAULT_FB`에 넣어 두면 QR 주소가 짧아진다.
