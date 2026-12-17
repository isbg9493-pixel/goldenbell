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

/**
 * 💰 MKL WORLD 학급 은행 허브(= 우리반 체크보드) 연결 코드 — 진행 화면 MKL 주기(mkl.js)와
 * 혼자 연습 ⚔️ 대결의 '우리 반 친구 목록·체크보드로 대결 알림'(duel.js)이 함께 쓴다.
 * 혼자 연습은 위 DEFAULT_FB 로 연결된 골든벨(내 학교)일 때만 이 허브에 붙는다(다른 학교 골든벨이 내 반에 붙지 않게).
 */
window.MKL_HUB = 'AIzaSyD5dz7lP6ms7ugJcKFAJkzSB1kgjJUqdpM.classcheck-a6747.asia-southeast1';
