/**
 * 기본 Firebase 연결 정보 (내 학교용)
 *
 * setup.html 마지막 단계에서 나오는 "연결 코드"(apiKey.projectId.region 모양)를 아래 따옴표 안에 붙여 넣으면,
 * 주소 뒤에 ?fb=... 를 붙이지 않아도 이 Firebase로 바로 연결된다. QR이 짧아져서 학생 기기가 더 잘 읽는다.
 *
 * 비워 두면: 주소의 ?fb=... → 이 기기에 저장된 값 순서로 찾는다.
 * 이 값은 비밀이 아니다(브라우저에 어차피 보이는 값). 보안은 database.rules.json이 지킨다.
 */
window.DEFAULT_FB = 'AIzaSyDqXbrvfwHuL4nmM_wwya_tsplb_OeiPZQ.goldenbell-2633f.asia-southeast1';
