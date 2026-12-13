/**
 * 도전! 골든벨 — Firebase 연결 (모듈)
 *
 * 하는 일
 *   1) 연결 정보(fb 코드)를 찾는다: 주소 ?fb= → 이 기기 저장값 → config.js 기본값
 *   2) 익명 로그인 → 기기마다 이름 없는 번호(uid)가 생긴다. 새로고침해도 같은 번호가 유지된다
 *   3) 화면 코드가 쓰기 쉬운 얇은 도구(window.FB)를 만들고 fbReady를 푼다
 *
 * 다른 파일은 Firebase SDK를 직접 부르지 않고 window.FB만 쓴다.
 * (나중에 SDK 버전을 올리거나 시험용 가짜 DB로 바꿀 때 이 파일 하나만 고치면 된다)
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getDatabase, ref, onValue, get, set, update, remove, runTransaction, onDisconnect, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js';

/** fb 코드(apiKey.projectId.region) → firebaseConfig */
export function configFromCode(code) {
  const p = String(code || '').trim().split('.');
  if (p.length !== 3 || !p[0] || !p[1] || !p[2]) return null;
  const [apiKey, projectId, region] = p;
  const databaseURL = region === 'us-central1'
    ? 'https://' + projectId + '-default-rtdb.firebaseio.com'
    : 'https://' + projectId + '-default-rtdb.' + region + '.firebasedatabase.app';
  return { apiKey, authDomain: projectId + '.firebaseapp.com', projectId, databaseURL };
}

function pickCode() {
  const q = new URLSearchParams(location.search).get('fb');
  const def = window.DEFAULT_FB || '';
  let saved = '';
  try { saved = localStorage.getItem('gb_fb') || ''; } catch (e) {}
  if (q && configFromCode(q)) { try { localStorage.setItem('gb_fb', q); } catch (e) {} return q; }
  if (saved && configFromCode(saved)) return saved;
  if (def && configFromCode(def)) return def;
  return '';
}

async function boot() {
  const code = pickCode();
  if (!code) throw Object.assign(new Error('NO_CONFIG'), { code: 'NO_CONFIG' });
  const app = initializeApp(configFromCode(code));
  const auth = getAuth(app);
  const db = getDatabase(app);

  const user = await new Promise((res, rej) => {
    const off = onAuthStateChanged(auth, (u) => { if (u) { off(); res(u); } });
    signInAnonymously(auth).catch((e) => { off(); rej(e); });
  });

  /* 빈 경로('')는 SDK가 거부한다 → 최상위(root)로 바꿔 준다. host.js가 여러 경로를 한 번에 쓸 때 ''를 쓴다 */
  const R = (p) => (p ? ref(db, p) : ref(db));

  const cfg = configFromCode(code);
  const FB = {
    uid: user.uid,
    projectId: cfg.projectId, dbURL: cfg.databaseURL,   // 🛡️ 보안 규칙 도우미(rules-card.js)가 Firebase 콘솔 주소를 만들 때
    fbParam: code === (window.DEFAULT_FB || '') ? '' : code,   // 기본값이면 주소에 안 붙인다(QR이 짧아짐)
    offset: 0,
    connected: false,
    now: () => Date.now() + FB.offset,
    on: (p, cb, onErr) => onValue(R(p), (s) => cb(s.val()), (e) => { console.warn('[FB.on]', p, e); if (onErr) onErr(e); }),
    get: (p) => get(R(p)).then((s) => s.val()),
    set: (p, v) => set(R(p), v),
    update: (p, v) => update(R(p), v),
    remove: (p) => remove(R(p)),
    tx: (p, fn) => runTransaction(R(p), fn),
    onDisc: (p) => onDisconnect(R(p)),
    ts: () => serverTimestamp()
  };

  onValue(ref(db, '.info/serverTimeOffset'), (s) => { FB.offset = Number(s.val()) || 0; });

  /* 연결 표시: 한 번이라도 연결된 뒤 1.5초 넘게 끊겨 있을 때만 빨간 띠를 띄운다 */
  let ever = false, badT = 0;
  const neverT = setTimeout(() => { if (!ever) window.setConn(false); }, 6000);
  onValue(ref(db, '.info/connected'), (s) => {
    FB.connected = !!s.val();
    clearTimeout(badT);
    if (FB.connected) { ever = true; clearTimeout(neverT); window.setConn(true); }
    else if (ever) badT = setTimeout(() => { if (!FB.connected) window.setConn(false); }, 1500);
    (FB._connWatchers || []).forEach((fn) => { try { fn(FB.connected); } catch (e) {} });
  });
  FB.onConnected = (fn) => { (FB._connWatchers = FB._connWatchers || []).push(fn); };

  window.FB = FB;
  return FB;
}

/* setup.html은 연결 시험을 직접 하므로 자동 부팅하지 않는다 */
if (!window.NO_FB_BOOT) {
  boot().then((FB) => window.__fbResolve(FB), (e) => { console.error(e); window.__fbReject(e); });
}
