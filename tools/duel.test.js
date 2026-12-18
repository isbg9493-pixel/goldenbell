// ⚔️ 1대1 대결 + 📝 오답 공책 시험 (혼자 연습 화면 두 대를 가짜 Firebase 로 붙인다). 실행: npm i jsdom && node tools/duel.test.js → "모두 통과"
// 화면 사진용: DUMP=폴더 를 주면 그 순간의 HTML 을 남긴다.
const { JSDOM } = require('jsdom');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const DB = { data: {}, subs: [] };
const segs = p => String(p || '').split('/').filter(Boolean);
const getAt = p => { let n = DB.data; for (const s of segs(p)) { if (n == null || typeof n !== 'object') return null; n = n[s]; } return n === undefined ? null : JSON.parse(JSON.stringify(n)); };
const clean = o => { if (o && typeof o === 'object') for (const k of Object.keys(o)) { o[k] = clean(o[k]); if (o[k] == null || (typeof o[k] === 'object' && !Object.keys(o[k]).length)) delete o[k]; } return o; };
const resolveTs = v => { if (v && typeof v === 'object') { if (v['.sv'] === 'timestamp') return Date.now(); if (Array.isArray(v)) return v.map(resolveTs); const o = {}; Object.keys(v).forEach(k => o[k] = resolveTs(v[k])); return o; } return v; };
function setAt(p, v) { const s = segs(p); v = resolveTs(JSON.parse(JSON.stringify(v === undefined ? null : v))); let n = DB.data; for (let i = 0; i < s.length - 1; i++) { if (!n[s[i]] || typeof n[s[i]] !== 'object') n[s[i]] = {}; n = n[s[i]]; } if (v === null) delete n[s[s.length - 1]]; else n[s[s.length - 1]] = v; }
let pending = false;
function fire() { if (pending) return; pending = true; setTimeout(() => { pending = false; clean(DB.data); DB.subs.forEach(s => { const v = JSON.stringify(getAt(s.p)); if (v !== s.last) { s.last = v; try { s.cb(JSON.parse(v)); } catch (e) { errors.push(e); console.error('SUB ERR', s.who, e); } } }); }, 0); }
const errors = [], fails = [];
const ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fails.push(m); };
/* 가짜 규칙: 실제 database.rules.json 의 duel 부분 가운데 핵심만 (남의 전적 쓰기·한 번에 두 판 올리기·남의 방 쓰기 거절) */
function canWrite(uid, p, v) {
  const s = segs(p);
  if (s[0] !== 'duel') return true;
  if (s[1] === 'rec') {
    if (s[2] !== uid) return false;
    const old = getAt('duel/rec/' + uid) || { w: 0, l: 0, d: 0, p: 0 }, nw = s.length === 3 ? v : Object.assign({}, old, { [s[3]]: v });
    if (!nw) return true;
    return (nw.w + nw.l + nw.d) <= (old.w + old.l + old.d) + 1 && nw.p <= old.p + 3;
  }
  if (s[1] === 'lobby') return s[2] === uid;
  if (s[1] === 'invite') return s[2] === uid || v == null || (s.length === 3 && v.from === uid);
  if (s[1] === 'party') {
    const r = getAt('duel/party/' + s[2]);
    if (!r || r.st === 'done' || (r.players && r.players[uid])) return true;
    return s[3] === 'players' && s[4] === uid && s.length === 5 && r.st === 'wait';
  }
  if (s[1] === 'rooms') { const r = getAt('duel/rooms/' + s[2]); return !r || r.st === 'done' || (r.host && r.host.uid === uid) || (r.guest && r.guest.uid === uid) || (r.st === 'wait' && !r.guest); }
  return false;
}
function makeFB(uid, who) {
  const deny = () => Object.assign(new Error('PERMISSION_DENIED'), { code: 'PERMISSION_DENIED' });
  const chk = (p, v) => { if (!canWrite(uid, p, v)) throw deny(); };
  const noUndef = (v, w) => { if (v === undefined) throw new Error('undefined value at ' + w); if (v && typeof v === 'object') Object.keys(v).forEach(k => noUndef(v[k], w + '/' + k)); };
  return { uid, offset: 0, connected: true, now: () => Date.now(),
    on: (p, cb) => { const s = { p, cb, last: undefined, who }; DB.subs.push(s); fire(); return () => { DB.subs = DB.subs.filter(x => x !== s); }; },
    get: async p => getAt(p), set: async (p, v) => { noUndef(v, p); chk(p, v); setAt(p, v); fire(); },
    update: async (p, o) => { Object.keys(o).forEach(k => { noUndef(o[k], k); chk(p + '/' + k, o[k]); }); Object.keys(o).forEach(k => setAt(p + '/' + k, o[k])); fire(); },
    remove: async p => { chk(p, null); setAt(p, null); fire(); }, ts: () => ({ '.sv': 'timestamp' }), onConnected() {} };
}
/* 가짜 체크보드(MKL 허브) — wonri-engine bank-client 의 connectHub 가 돌려주는 것 가운데 대결이 쓰는 것만, 규칙(duelcall)도 흉내 */
const HUB = { roster: { s01: { no: 1, name: '가람' }, s02: { no: 2, name: '나래' }, s03: { no: 3, name: '다솜' }, s04: { no: 4, name: '라온' }, s05: { no: 5, name: '전학', active: false } },
  pins: { s01: '1357', s02: '2468', s03: '3579', s04: '4680' }, bind: {}, duelcall: {}, subs: [] };
const hfire = () => setTimeout(() => HUB.subs.slice().forEach((x) => { const v = JSON.stringify(HUB.duelcall[x.to] || null); if (v !== x.last) { x.last = v; x.cb(JSON.parse(v)); } }), 0);
const hsub = (to, cb) => { const x = { to, cb, last: undefined }; HUB.subs.push(x); hfire(); return () => { HUB.subs = HUB.subs.filter((y) => y !== x); }; };
function hubLib(uid) {
  return { connectHub: async () => {
    const bound = () => { const b = HUB.bind[uid]; return b && HUB.pins[b.s] === b.p ? b.s : null; };
    const H = { uid, sid: null, now: () => Date.now(),
      roster: async () => Object.keys(HUB.roster).map((sid) => Object.assign({ sid }, HUB.roster[sid])).filter((x) => x.active !== false).sort((a, b) => a.no - b.no),
      hasPin: async (sid) => !!HUB.pins[sid], probe: async (sid) => bound() === sid, resume: async () => bound(),
      login: async (sid, pin) => { HUB.bind[uid] = { s: sid, p: String(pin) }; return true; },
      logout: async () => { delete HUB.bind[uid]; H.sid = null; },
      callSend: async (to, v) => { const me = bound(), old = HUB.duelcall[to]; if (!me || to === me || !HUB.roster[to] || (old && old.from !== me && !old.st && old.at > Date.now() - 60000)) return false;
        HUB.duelcall[to] = { from: me, n: v.n, code: v.code, at: Date.now(), w: v.w || 0, l: v.l || 0, d: v.d || 0, p: v.p || 0, g: v.g, rg: v.rg ? String(v.rg).slice(0, 40) : undefined }; hfire(); return true; },
      callCancel: async (to) => { const c = HUB.duelcall[to]; if (!c || c.from !== bound()) return false; delete HUB.duelcall[to]; hfire(); return true; },
      callAnswer: async (st) => { const me = bound(); if (!me || !HUB.duelcall[me]) return false; if (st == null) delete HUB.duelcall[me]; else HUB.duelcall[me].st = st; hfire(); return true; },
      onCall: (cb) => hsub(bound(), cb), watchCall: (to, cb) => hsub(to, (v) => cb(v && v.from === bound() ? v : null)) };
    return H;
  } };
}
// 혼자 연습 → [⚔️ 1대1 대결] → 📚 문제 범위 고르기 → [✅ 이 범위로 대결하러 가기]
async function goDuel(w) {
  w.document.getElementById('duel').click();
  await waitFor(() => w.document.getElementById('duRangeOk'));
  w.document.getElementById('duRangeOk').click();
}
function page(uid, who, opt) {
  opt = opt || {};
  const html = fs.readFileSync(path.join(ROOT, 'practice.html'), 'utf8');
  const dom = new JSDOM(html.replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, ''), { runScripts: 'dangerously', url: 'https://x.github.io/goldenbell/practice.html' + (opt.search || ''), pretendToBeVisual: true });
  const w = dom.window;
  w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {} });
  w.__hubLib = opt.hub ? hubLib(uid) : false;
  if (opt.name) w.localStorage.setItem('gb_name', JSON.stringify(opt.name));
  w.AudioContext = undefined; w.confirm = () => true; w.AK = { confirm: async () => true, prompt: async () => '', alert: async () => {} }; w.__duelFast = 40;
  w.console = Object.assign(Object.create(console), { error: (...a) => { console.error('PAGE ERR', who, ...a); errors.push(a[0]); }, warn: () => {} });
  w.addEventListener('error', e => { console.error('WINDOW ERR', who, e.error); errors.push(e.error); });
  const srcs = [...html.matchAll(/<script src="(js\/[^"]+|data\/[^"]+)"><\/script>/g)].map(m => m[1]);
  for (const s of srcs) { const el = w.document.createElement('script'); el.textContent = fs.readFileSync(path.join(ROOT, s.split('?')[0]), 'utf8'); w.document.body.appendChild(el); }
  w.FB = makeFB(uid, who); w.__fbResolve(w.FB);
  return w;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const $ = (w, id) => w.document.getElementById(id);
const text = w => $(w, 'app').textContent;
const dump = (w, name) => { if (!process.env.DUMP) return; fs.mkdirSync(process.env.DUMP, { recursive: true });
  fs.writeFileSync(path.join(process.env.DUMP, name + '.html'), '<!doctype html>' + w.document.documentElement.outerHTML.replace(/<script[\s\S]*?<\/script>/g, '').replace(/href="css\//g, 'href="' + path.join(ROOT, 'css') + '/')); };
const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } return false; };

(async () => {
  console.log('① 오답 공책');
  const A = page('UA', 'A'), B = page('UB', 'B');
  await sleep(80);
  ok(!$(A, 'note'), '틀린 문제가 없으면 오답 공책 단추가 없음');
  const curQ = w => { const t = w.document.querySelector('.pr-q').textContent; return w.Bank.all().find(q => q.q === t); };
  const rightOf = q => q.type === '객관식' ? String(q.a).replace(/[^1-4]/g, '') : q.a;
  const wrongOf = q => q.type === 'OX' ? (String(q.a).toUpperCase() === 'O' ? 'X' : 'O') : q.type === '객관식' ? String((+rightOf(q) % 4) + 1) : '엉뚱한답';
  const put = (w, a, q) => { if (q.type === '단답') { $(w, 'ans').value = a; $(w, 'send').click(); } else w.document.querySelector('[data-a="' + a + '"]').click(); };
  A.document.querySelector('[data-k=mode][data-v=prac]').click(); await sleep(20);
  $(A, 'go').click(); await sleep(30);
  dump(A, 'pr-q');
  const missed = curQ(A); put(A, wrongOf(missed), missed); await sleep(30);
  dump(A, 'pr-res');
  ok(JSON.stringify(A.store('gb_pr_note')) === JSON.stringify([missed.id]), '틀린 문제가 오답 공책에 들어감');
  $(A, 'quit').click(); await sleep(20); dump(A, 'pr-end'); $(A, 'home').click(); await sleep(20);
  ok($(A, 'note') && /1문제/.test(text(A)), '처음 화면에 오답 공책 1문제');
  $(A, 'note').click(); await sleep(30);
  ok(curQ(A).id === missed.id, '오답 공책을 누르면 그 문제가 나옴');
  put(A, rightOf(missed), missed); await sleep(30); $(A, 'next').click(); await sleep(30);
  ok((A.store('gb_pr_note') || []).length === 0, '다시 풀어 맞히면 공책에서 빠짐');
  $(A, 'home').click(); await sleep(20);
  ok(!$(A, 'note'), '공책이 비면 단추도 사라짐');

  console.log('② 대결: 방 만들기 → 코드로 들어가기 → 7문제 → 승패·전적');
  A.store('gb_name', '1 가람'); B.store('gb_name', '2 나래');
  A.PR.home(); B.PR.home(); await sleep(30);
  // 📂 범위는 과목마다 접혀 있다
  dump(A, 'pr-home');
  ok([...A.document.querySelectorAll('details.pr-grp')].length >= 1 && ![...A.document.querySelectorAll('details.pr-grp')].some((d) => d.open), '혼자 연습 범위: 과목마다 접혀 있음');
  // 📚 대결에 들어가면 문제 범위부터
  $(A, 'duel').click();
  ok(await waitFor(() => $(A, 'duRangeOk') && /먼저 대결 문제 범위를 골라요/.test(text(A)) && /지금 범위/.test(text(A))), '대결에 들어가면 문제 범위 고르는 화면부터');
  ok(![...A.document.querySelectorAll('details.pr-grp')].some((d) => d.open), '대결 범위도 과목마다 접혀 있음');
  { const d0 = A.document.querySelector('details.pr-grp'); d0.open = true; d0.dispatchEvent(new A.Event('toggle'));
    const gb = d0.querySelector('[data-all]'); gb.click(); await sleep(30);
    ok(A.document.querySelector('details.pr-grp').open && /고르지 않음/.test(A.document.querySelector('details.pr-grp summary').textContent), '[모두 해제]를 눌러도 펼친 과목은 그대로, 접힌 줄에 "고르지 않음"');
    A.document.querySelector('details.pr-grp [data-all]').click(); await sleep(30); }
  dump(A, 'du-range');
  const boxes = [...A.document.querySelectorAll('[data-s]')];
  boxes.forEach((c) => { c.checked = false; c.dispatchEvent(new A.Event('change')); });
  ok(await waitFor(() => $(A, 'duRangeOk').disabled && /고른 범위 없음/.test(text(A))), '범위를 다 끄면 [대결하러 가기]가 잠김');
  const first = A.document.querySelector('[data-s]'); first.checked = true; first.dispatchEvent(new A.Event('change'));
  await waitFor(() => !$(A, 'duRangeOk').disabled);
  const rgA = text(A).match(/지금 범위 ([^·]+)/)[1].trim();
  ok(rgA && !/고른 범위 없음|모든 과목/.test(rgA), '한 단원만 고르면 그 단원 이름이 범위 글로 (' + rgA + ')');
  $(A, 'duRangeOk').click();
  ok(await waitFor(() => $(A, 'duMake') && /내 대결 문제/.test(text(A)) && text(A).includes(rgA)), '대결 홈에 "📚 내 대결 문제: …" 범위 글');
  $(A, 'duRange').click(); await waitFor(() => $(A, 'duRangeOk'));
  [...A.document.querySelectorAll('[data-all]')].forEach((b) => { const g = A.PR.groups().find((x) => x.name === b.dataset.all); if (g && !g.subs.every((x) => A.PR.set.subs[x.key] !== false)) b.click(); });
  await waitFor(() => /모든 과목·단원/.test(text(A)));
  ok(/모든 과목·단원/.test(text(A)), '[범위 바꾸기] → 모두 고르면 "모든 과목·단원"');
  $(A, 'duRangeOk').click(); await waitFor(() => $(A, 'duMake'));
  A.PR.home(); await sleep(20);
  await goDuel(A); await goDuel(B);
  ok(await waitFor(() => $(A, 'duMake') && $(B, 'duMake')), '두 기기 모두 대결 홈이 뜸');
  ok(await waitFor(() => /2 나래/.test(text(A))), '대기실에 상대 이름이 보임 (A 화면에 나래)');
  dump(A, 'du-home');
  $(A, 'duMake').click();
  ok(await waitFor(() => A.document.querySelector('.du-code')), '방을 만들면 4자리 코드가 크게 보임');
  const code = Object.keys(getAt('duel/rooms'))[0];
  ok(/^\d{4}$/.test(code) && getAt('duel/rooms/' + code + '/qs').length === 7, '방에 문제 7개가 들어 있음 (' + code + ')');
  ok(getAt('duel/lobby/UA').st === 'duel', '방에 들어가면 친구 목록에 "대결 중"으로 보임');
  dump(A, 'du-wait');
  $(B, 'duCode').value = '0000'; $(B, 'duJoin').click(); await sleep(60);
  ok(/없거나/.test(text(B)), '없는 코드는 안내만');
  $(B, 'duCode').value = code; $(B, 'duJoin').click();
  ok(await waitFor(() => getAt('duel/rooms/' + code + '/st') === 'play'), '친구가 들어오면 바로 시작');
  // 셋째 기기는 못 들어감
  const C = page('UC', 'C'); C.store('gb_name', '3 다솜'); await sleep(60); C.PR.home(); await sleep(20); await goDuel(C); await waitFor(() => $(C, 'duJoin'));
  $(C, 'duCode').value = code; $(C, 'duJoin').click(); await sleep(80);
  ok(/없거나|이미/.test(text(C)) && getAt('duel/rooms/' + code + '/guest/uid') === 'UB', '시작한 방에는 다른 친구가 못 들어감');
  let threw = false; try { await C.FB.set('duel/rooms/' + code + '/ans/UA/0', { a: 'x', ok: true, pts: 150 }); } catch (e) { threw = true; }
  ok(threw, '방에 없는 기기는 답을 쓸 수 없음 (규칙)');
  threw = false; try { await C.FB.set('duel/rec/UA', { n: 'x', w: 9, l: 0, d: 0, p: 99 }); } catch (e) { threw = true; }
  ok(threw, '남의 전적은 쓸 수 없음 (규칙)');
  threw = false; try { await C.FB.set('duel/rec/UC', { n: 'x', w: 5, l: 0, d: 0, p: 15 }); } catch (e) { threw = true; }
  ok(threw, '내 전적도 한 번에 여러 판을 올릴 수 없음 (규칙)');

  const qs = getAt('duel/rooms/' + code + '/qs');
  const right = q => q.type === '객관식' ? String(q.a).replace(/[^1-4]/g, '') : q.a;
  const wrong = q => q.type === 'OX' ? (String(q.a).toUpperCase() === 'O' ? 'X' : 'O') : q.type === '객관식' ? String((+right(q) % 4) + 1) : '엉뚱한답';
  const answer = (w, a, q) => { if (q.type === '단답') { $(w, 'duAns').value = a; $(w, 'duSend').click(); } else w.document.querySelector('[data-a="' + a + '"]').click(); };
  for (let i = 0; i < 7; i++) {
    const q = qs[i];
    ok(await waitFor(() => (getAt('duel/rooms/' + code + '/cur') || {}).i === i && A.document.getElementById('duBar') && B.document.getElementById('duBar')), (i + 1) + '번 문제가 두 화면에 뜸 (' + q.type + ')');
    if (i === 0) dump(A, 'du-q');
    answer(A, right(q), q);                       // A 는 다 맞힘
    if (i === 0) { await sleep(60); ok(/냈어요! 친구를 기다려요/.test(text(A)) && /1 가람 냈어요/.test(text(B)), '먼저 낸 쪽은 기다리고, 상대 화면에는 "냈어요"만 보임(답은 안 보임)'); }
    if (i < 6) answer(B, i % 2 ? right(q) : wrong(q), q);   // B 는 번갈아 틀림, 마지막 문제는 안 냄(시간 초과)
    ok(await waitFor(() => /정답/.test(text(A)) && A.document.querySelector('.du-vs'), 6000), '  → 둘 다 내면(또는 시간이 끝나면) 정답 공개');
    if (i === 0) dump(A, 'du-reveal');
  }
  ok(await waitFor(() => getAt('duel/rooms/' + code + '/st') === 'done' && /이겼어요/.test(text(A)) && /졌어요/.test(text(B))), '끝나면 A 는 승리, B 는 패배 화면');
  dump(A, 'du-win'); dump(B, 'du-lose');
  await sleep(100);
  const ra = getAt('duel/rec/UA'), rb = getAt('duel/rec/UB');
  ok(ra.w === 1 && ra.l === 0 && ra.p === 3 && ra.n === '1 가람', 'A 전적 1승 · 대결 점수 3 (' + JSON.stringify(ra) + ')');
  ok(rb.w === 0 && rb.l === 1 && rb.p === 1, 'B 전적 1패 · 대결 점수 1 (져도 +1)');
  const ansA = getAt('duel/rooms/' + code + '/ans/UA'), ansB = getAt('duel/rooms/' + code + '/ans/UB');
  ok(Object.values(ansA).every(a => a.ok && a.pts >= 100 && a.pts <= 150), '맞히면 100~150점 (빠를수록 높음)');
  ok(ansB[6] && ansB[6].ok === false && ansB[6].pts === 0, '시간 안에 못 내면 0점으로 넘어감');
  // 결과 화면을 다시 그려도 전적은 그대로
  setAt('duel/rooms/' + code + '/x', 1); fire(); await sleep(80);
  ok(getAt('duel/rec/UA').w === 1, '결과 화면이 다시 그려져도 전적이 두 번 오르지 않음');

  console.log('③ 대결 신청(대기실) + 중간에 나가기');
  $(A, 'duAgain').click(); $(B, 'duAgain').click();
  ok(await waitFor(() => $(A, 'duMake') && /1승 0패/.test(text(A)) && /0승 1패/.test(text(B))), '대결 홈에 내 전적이 보임');
  ok(await waitFor(() => /우리 반 대결 순위/.test(text(A)) && /1 가람/.test(A.document.querySelector('.du-top').textContent)), '우리 반 대결 순위에 전적이 나옴');
  ok(await waitFor(() => A.document.querySelector('[data-ch="UB"]')), '친구 목록의 친구 옆에 [대결 신청]');
  ok(await waitFor(() => { const r = A.document.querySelector('[data-ch="UB"]').closest('.du-row'); return /0승 1패/.test(r.textContent) && /새싹/.test(r.textContent) && /대결 기다리는 중/.test(r.textContent); }), '친구 목록에 등급·전적·상태가 보임');
  dump(A, 'du-friends');
  A.document.querySelector('[data-ch="UB"]').click();
  ok(await waitFor(() => $(B, 'duAcc') && B.document.getElementById('duPop')), 'B 화면에 대결 신청 알림 창');
  ok(/📚 문제: 모든 과목·단원 · 7문제/.test($(B, 'duPop').textContent), '알림 창에 신청한 친구의 문제 범위');
  dump(B, 'du-invite');
  $(B, 'duAcc').click();
  ok(await waitFor(() => { const r = getAt('duel/rooms'); return r && Object.values(r).some(x => x.st === 'play' && x.host.uid === 'UA' && x.guest && x.guest.uid === 'UB'); }), '받으면 바로 대결 시작');
  ok(!getAt('duel/invite/UB'), '받은 신청은 지워짐');
  const code2 = Object.keys(getAt('duel/rooms')).find(k => getAt('duel/rooms/' + k + '/st') === 'play');
  await waitFor(() => $(B, 'duLeave') && B.document.getElementById('duBar'));
  $(B, 'duLeave').click();                        // B 가 중간에 나감
  ok(await waitFor(() => /이겼어요/.test(text(A)) && /중간에 나갔어요/.test(text(A))), '상대가 나가면 남은 쪽이 이김');
  await sleep(100);
  ok(getAt('duel/rec/UA').w === 2, 'A 2승');
  ok(getAt('duel/rooms/' + code2 + '/forfeit') === 'UB', '기권 기록');

  console.log('④ 혼자 연습 중에도 알림 · 다음에 · 시간 초과 · 대결 중 친구');
  $(A, 'duAgain').click(); await waitFor(() => $(A, 'duMake'));
  $(B, 'duBack').click(); await waitFor(() => $(B, 'go'));
  ok(await waitFor(() => (getAt('duel/lobby/UB') || {}).st === 'practice'), '혼자 연습으로 돌아가도 친구 목록에 남음 (연습 중)');
  ok(await waitFor(() => /혼자 연습 중/.test((A.document.querySelector('[data-ch="UB"]') || { closest: () => ({ textContent: '' }) }).closest('.du-row').textContent)), 'A 목록에 B 가 "혼자 연습 중"');
  ok(await waitFor(() => /친구 \d+명/.test(($(B, 'duOnline') || {}).textContent || '')), '혼자 연습 처음 화면에 접속한 친구 수');
  $(B, 'go').click(); await waitFor(() => B.document.querySelector('.pr-q'));
  A.document.querySelector('[data-ch="UB"]').click();
  ok(await waitFor(() => $(B, 'duPop') && B.document.querySelector('.pr-q')), '연습 문제를 풀던 중에도 알림 창이 뜸');
  dump(B, 'du-invite-practice');
  $(B, 'duDec').click();
  ok(await waitFor(() => $(A, 'duMake') && /다음에/.test($(A, 'toast').textContent)), '[다음에]를 누르면 신청한 쪽은 안내를 보고 대결 홈으로');
  ok(!getAt('duel/invite/UB') && !Object.values(getAt('duel/rooms') || {}).some(r => r.st === 'wait'), '거절한 신청·방은 지워짐');
  ok(B.document.querySelector('.pr-q') && !$(B, 'duPop'), 'B 는 풀던 연습을 그대로 이어 감');
  // 받기: 풀던 연습을 멈추고 대결로
  await waitFor(() => A.document.querySelector('[data-ch="UB"]'));
  A.document.querySelector('[data-ch="UB"]').click();
  await waitFor(() => $(B, 'duAcc')); $(B, 'duAcc').click();
  ok(await waitFor(() => B.document.getElementById('duBar') || B.document.querySelector('.du-count')), '연습 중에 받아도 바로 대결 화면');
  ok(!B.PR.playing(), '풀던 연습은 멈춤');
  // C 가 대결 중인 B 에게 신청 → 목록에서 막힘, 억지로 보내도 'busy' 로 돌아옴
  C.PR.home(); await sleep(20); await goDuel(C);
  ok(await waitFor(() => { const b = C.document.querySelector('[data-ch="UB"]'); return b && b.disabled; }), '대결 중인 친구의 [대결 신청]은 눌리지 않음');
  const D = page('UD', 'D'); D.store('gb_name', '4 라온'); await sleep(60); D.PR.home(); await sleep(20); await goDuel(D); await waitFor(() => $(D, 'duMake'));
  // 시간 초과: D → C 신청, C 는 아무것도 안 누름
  await waitFor(() => D.document.querySelector('[data-ch="UC"]'));
  D.document.querySelector('[data-ch="UC"]').click();
  ok(await waitFor(() => $(C, 'duPop')), 'C 에게 알림');
  ok(await waitFor(() => $(D, 'duMake') && /답하지 않았어요/.test($(D, 'toast').textContent) && !$(C, 'duPop'), 3000), '시간이 지나면 신청이 취소되고 알림 창도 닫힘');
  // 바쁨: B(대결 중)에게 억지 신청
  await D.FB.set('duel/rooms/7777', { created: Date.now(), st: 'wait', host: { uid: 'UD', n: '4 라온', g: 'm', p: 0 }, qs: [{ type: 'OX', q: 'x', a: 'O' }] });
  await D.FB.set('duel/invite/UB', { from: 'UD', n: '4 라온', code: '7777', at: Date.now() });
  ok(await waitFor(() => getAt('duel/rooms/7777/no') === 'busy' && !getAt('duel/invite/UB')), '대결 중인 친구에게 온 신청은 "대결 중"으로 돌려보냄');
  ok(!$(B, 'duPop'), '대결 중에는 알림 창이 뜨지 않음');

  console.log('④-2 🙈 선생님이 숨긴 과목·단원');
  {
    const g0 = A.PR.groups()[0], k1 = g0.subs[0].key, gLast = A.PR.groups().slice(-1)[0].name;
    setAt('practice', { hide: k1 + '\n' + gLast, at: Date.now() }); fire();
    const H1 = page('UH1', 'H1'); await sleep(150);
    const names = H1.PR.groups().map((g) => g.name), keys = [].concat(...H1.PR.groups().map((g) => g.subs.map((x) => x.key)));
    ok(!keys.includes(k1) && !names.includes(gLast) && names.length >= 1, '숨긴 단원·과목은 혼자 연습 범위에 안 보임');
    ok(!H1.PR.pool().some((q) => (q.subj + (q.cat ? ' · ' + q.cat : '')) === gLast), '숨긴 과목 문제는 대결 문제(pool)에도 안 나옴');
    setAt('practice', null); fire();
  }

  console.log('⑤ 🔗 체크보드(MKL) 연결: 우리 반 명단 · 골든벨 밖 친구에게 신청 · 체크보드에서 받기 → ?duel= 로 바로 입장');
  HUB.bind.UP1 = { s: 's01', p: '1357' };                       // P1 은 이미 체크보드에 로그인된 기기
  const P1 = page('UP1', 'P1', { hub: true, name: '예전이름' }), P2 = page('UP2', 'P2', { hub: true });
  await sleep(120);
  ok(await waitFor(() => P1.Duel._state().hubState === 'on' && P1.store('gb_name') === '가람'), '이미 로그인된 기기: 저절로 연결, 대결 이름 = 체크보드 이름');
  ok(await waitFor(() => (getAt('duel/lobby/UP1') || {}).hs === 's01'), '접속 표시에 체크보드 번호(hs)');
  await goDuel(P2);
  ok(await waitFor(() => $(P2, 'duName') && $(P2, 'duLink2')), '연결 안 한 기기: 이름 쓰기 화면에 [🔗 체크보드로 연결]');
  $(P2, 'duLink2').click();
  ok(await waitFor(() => P2.document.querySelector('[data-sid="s02"]') && !P2.document.querySelector('[data-sid="s05"]')), '체크보드 명단(전학생 빼고)에서 이름 고르기');
  P2.document.querySelector('[data-sid="s02"]').click(); await waitFor(() => $(P2, 'duPin'));
  $(P2, 'duPin').value = '1111'; $(P2, 'duPinOk').click();
  ok(await waitFor(() => /비밀번호가 달라요/.test(text(P2))), '틀린 비밀번호는 거절');
  $(P2, 'duPin').value = '2468'; $(P2, 'duPinOk').click();
  ok(await waitFor(() => P2.Duel._state().hubSid === 's02' && $(P2, 'duMake') && /체크보드와 연결됨/.test(text(P2))), '맞는 비밀번호 → 연결되고 대결 홈');
  dump(P2, 'du-class');
  await goDuel(P1);
  const rowOf = (w, sid) => { const b = w.document.querySelector('[data-cs="' + sid + '"]'); return b ? b.closest('.du-row') : null; };
  ok(await waitFor(() => rowOf(P1, 's04') && rowOf(P1, 's02') && rowOf(P1, 's03') && !rowOf(P1, 's01')), '우리 반 명단 전체가 목록에(나는 빼고)');
  ok(/라온/.test(rowOf(P1, 's04').textContent) && /새싹/.test(rowOf(P1, 's04').textContent) && /0승 0패/.test(rowOf(P1, 's04').textContent) && /체크보드로 알림/.test(rowOf(P1, 's04').textContent), '골든벨을 안 연 친구도 이름·등급·전적·점수·[대결 신청] (체크보드로 알림)');
  ok(await waitFor(() => /대결 기다리는 중/.test(rowOf(P1, 's02').textContent)), '골든벨 대결 홈에 있는 친구는 "대결 기다리는 중"');
  rowOf(P1, 's04').querySelector('button').click();
  ok(await waitFor(() => HUB.duelcall.s04 && HUB.duelcall.s04.from === 's01' && /라온 님에게/.test(text(P1)) && /체크보드/.test(text(P1))), '[대결 신청] → 체크보드 duelcall 에 신청이 적히고 기다리는 화면');
  ok(typeof HUB.duelcall.s04.rg === 'string' && HUB.duelcall.s04.rg.length > 0, '체크보드 신청에도 문제 범위 글(rg)');
  const hcode = HUB.duelcall.s04.code;
  ok(getAt('duel/rooms/' + hcode + '/st') === 'wait', '골든벨에 대결 방이 만들어짐 (' + hcode + ')');
  HUB.duelcall.s04.st = 'ok'; hfire();                          // 라온이 체크보드 화면에서 [받기]
  ok(await waitFor(() => /친구가 받았어요/.test(text(P1))), '체크보드에서 받으면 "받았어요! 들어오는 중…"');
  HUB.bind.UP4 = { s: 's04', p: '4680' };
  const P4 = page('UP4', 'P4', { hub: true, search: '?duel=' + hcode });   // 체크보드가 새 창으로 연 골든벨
  ok(await waitFor(() => getAt('duel/rooms/' + hcode + '/st') === 'play' && getAt('duel/rooms/' + hcode + '/guest/n') === '라온', 6000), '?duel= 로 열린 골든벨이 이름을 묻지 않고 바로 들어가 시작 (이름 = 체크보드 이름)');
  ok(P4.location.search === '', '주소의 ?duel= 은 지움(새로 고쳐도 다시 안 들어감)');
  ok(await waitFor(() => !HUB.duelcall.s04), '시작하면 체크보드 신청은 지워짐');
  await waitFor(() => $(P4, 'duLeave') && P4.document.getElementById('duBar'));
  $(P4, 'duLeave').click();
  ok(await waitFor(() => /이겼어요/.test(text(P1))), '대결이 끝까지 감(라온 기권 → 가람 승)');
  await sleep(100);
  ok(getAt('duel/rec/UP1').hs === 's01', '전적에 체크보드 번호(hs)가 남음');
  ok(await waitFor(() => rowOf(P4, 's01') && /1승 0패/.test(rowOf(P4, 's01').textContent) && /3점/.test(rowOf(P4, 's01').textContent)), '다른 친구 목록에서 가람의 전적·점수가 체크보드 번호로 이어짐');
  $(P1, 'duAgain').click();
  // 골든벨 안에 있는 친구(체크보드 연결) → 골든벨 화면에도 알림 → [다음에]
  await waitFor(() => rowOf(P1, 's02'));
  rowOf(P1, 's02').querySelector('button').click();
  ok(await waitFor(() => $(P2, 'duPop') && /가람/.test($(P2, 'duPop').textContent) && /1승 0패/.test($(P2, 'duPop').textContent)), '체크보드로 보낸 신청이 골든벨에 있는 친구 화면에도 알림 창');
  $(P2, 'duDec').click();
  ok(await waitFor(() => $(P1, 'duMake') && /다음에/.test($(P1, 'toast').textContent)), '[다음에] → 신청한 쪽은 안내 후 대결 홈');
  ok(!HUB.duelcall.s02, '거절한 신청은 지워짐');
  // 다시 신청 → 이번엔 골든벨 화면에서 [받기]
  await waitFor(() => rowOf(P1, 's02')); rowOf(P1, 's02').querySelector('button').click();
  ok(await waitFor(() => $(P2, 'duAcc')), '다시 알림');
  $(P2, 'duAcc').click();
  ok(await waitFor(() => { const r = getAt('duel/rooms'); return r && Object.values(r).some((x) => x.st === 'play' && x.host.uid === 'UP1' && x.guest && x.guest.uid === 'UP2'); }), '골든벨 화면에서 받아도 바로 시작');
  // 체크보드 연결 끊기
  await waitFor(() => $(P2, 'duLeave') && P2.document.getElementById('duBar')); $(P2, 'duLeave').click();
  await waitFor(() => $(P2, 'duUnlink'));
  $(P2, 'duUnlink').click();
  ok(await waitFor(() => $(P2, 'duLink') && !HUB.bind.UP2), '[연결 끊기] → 체크보드 로그아웃, 다시 [연결하기]');


  console.log('⑦ 👥 여럿이 대결: 개인전 · 토너먼트(관전)');
  {
    const names = ['가온', '나비', '다래', '라희', '마루'];
    const Q = names.map((n, k) => page('UQ' + (k + 1), 'Q' + (k + 1), { name: (k + 1) + ' ' + n }));
    await sleep(120);
    for (const w of Q.slice(0, 4)) { await goDuel(w); await waitFor(() => $(w, 'duMake')); }
    ok(Q[0].document.querySelector('[data-party="all"]') && Q[0].document.querySelector('[data-party="cup"]'), '대결 홈에 [🏃 개인전 방]·[🏆 토너먼트 방]');
    Q[0].document.querySelector('[data-party="all"]').click();
    ok(await waitFor(() => Q[0].document.querySelector('.du-code') && /개인전 방/.test(text(Q[0]))), '개인전 방을 만들면 코드가 크게');
    const pc = Object.keys(getAt('duel/party')).find((c) => getAt('duel/party/' + c).mode === 'all');
    ok(/^\d{4}$/.test(pc) && getAt('duel/party/' + pc + '/qs').length === 7, '개인전 방에 문제 7개 (' + pc + ')');
    ok($(Q[0], 'paStart').disabled && /2명 더/.test(text(Q[0])), '혼자면 [시작하기]가 잠김 (3명부터)');
    const joinCode = async (w, c) => { $(w, 'duCode').value = c; $(w, 'duJoin').click(); };
    await joinCode(Q[1], pc); await joinCode(Q[2], pc);
    ok(await waitFor(() => /3명/.test(text(Q[0])) && !$(Q[0], 'paStart').disabled && /다래/.test(text(Q[0]))), '같은 코드 칸으로 들어오면 대기실에 모두 보이고 [시작하기]가 열림');
    ok(!$(Q[1], 'paStart') && /방장이 시작하면/.test(text(Q[1])), '방장이 아니면 시작 단추 대신 안내');
    dump(Q[0], 'pa-wait');
    let threw = false; try { await Q[4].FB.set('duel/party/' + pc + '/cur', { i: 5 }); } catch (e) { threw = true; }
    ok(threw, '방에 없는 사람은 방을 고칠 수 없음 (규칙)');
    $(Q[0], 'paStart').click();
    ok(await waitFor(() => getAt('duel/party/' + pc + '/st') === 'play'), '시작!');
    await goDuel(Q[4]); await waitFor(() => $(Q[4], 'duCode')); await joinCode(Q[4], pc);
    ok(await waitFor(() => /이미 시작/.test(text(Q[4]) + $(Q[4], 'toast').textContent)) && !getAt('duel/party/' + pc + '/players/UQ5'), '시작한 방에는 못 들어감');
    const qsP = getAt('duel/party/' + pc + '/qs');
    const ansP = (w, q, good) => { const a = good ? right(q) : wrong(q); if (q.type === '단답') { $(w, 'paAns').value = a; $(w, 'paSend').click(); } else w.document.querySelector('[data-a="' + a + '"]').click(); };
    for (let i = 0; i < 7; i++) {
      const q = qsP[i];
      ok(await waitFor(() => (getAt('duel/party/' + pc + '/cur') || {}).i === i && Q.slice(0, 3).every((w) => $(w, 'paBar'))), (i + 1) + '번 문제가 세 화면에 뜸');
      if (i === 0) dump(Q[0], 'pa-q');
      ansP(Q[0], q, true); ansP(Q[1], q, false); ansP(Q[2], q, i < 6);
      ok(await waitFor(() => /정답/.test(text(Q[0])) && Q[0].document.querySelector('.pa-vs')), '  → 모두 내면 정답 공개 (세 명의 답판)');
      if (i === 0) { dump(Q[0], 'pa-reveal'); ok(Q[0].document.querySelectorAll('.pa-vs .du-side').length === 3, '정답 공개에 세 명 모두'); }
    }
    ok(await waitFor(() => getAt('duel/party/' + pc + '/st') === 'done' && /1등이에요/.test(text(Q[0])) && /3등이에요/.test(text(Q[1]))), '끝나면 순위 (가온 1등 · 나비 3등)');
    dump(Q[0], 'pa-end');
    await sleep(100);
    ok(getAt('duel/rec/UQ1').w === 1 && getAt('duel/rec/UQ1').p === 3 && getAt('duel/rec/UQ2').l === 1 && getAt('duel/rec/UQ3').p === 1, '전적: 1등 = 승(+3), 나머지 = 패(+1)');

    console.log('  🏆 토너먼트 (4명 · 대진표 · 관전)');
    for (const w of Q.slice(0, 4)) { if ($(w, 'paAgain')) $(w, 'paAgain').click(); else { w.Duel.home(); } }
    await waitFor(() => Q.slice(0, 4).every((w) => $(w, 'duMake')));
    Q[0].document.querySelector('[data-party="cup"]').click();
    await waitFor(() => $(Q[0], 'paStart'));
    const cc = Object.keys(getAt('duel/party')).find((c) => getAt('duel/party/' + c).mode === 'cup' && getAt('duel/party/' + c).st === 'wait');
    for (const w of Q.slice(1, 4)) await joinCode(w, cc);
    ok(await waitFor(() => /4명/.test(text(Q[0]))), '토너먼트 대기실에 4명');
    $(Q[0], 'paStart').click();
    ok(await waitFor(() => getAt('duel/party/' + cc + '/st') === 'play' && getAt('duel/party/' + cc + '/seeds').length === 4), '시작하면 대진표(4자리)');
    const byUid = { UQ1: Q[0], UQ2: Q[1], UQ3: Q[2], UQ4: Q[3] };
    let matches = 0, sawWatch = false, guard = 0;
    while (getAt('duel/party/' + cc + '/st') === 'play' && guard++ < 40) {
      const cur = getAt('duel/party/' + cc + '/cur'); if (!cur) break;
      const A1 = byUid[cur.a], B1 = byUid[cur.b];
      if (!(await waitFor(() => A1.document.querySelector('.pr-q') && B1.document.querySelector('.pr-q') && (getAt('duel/party/' + cc + '/cur') || {}).i === cur.i && (getAt('duel/party/' + cc + '/cur') || {}).k === cur.k))) { ok(false, '경기 화면이 뜸'); break; }
      if (cur.i === 0) matches++;
      const watcher = Object.keys(byUid).find((u) => u !== cur.a && u !== cur.b && !(getAt('duel/party/' + cc + '/left') || {})[u]);
      if (watcher && !sawWatch && await waitFor(() => byUid[watcher].document.querySelector('.pr-q'))) {
        const W = byUid[watcher];
        sawWatch = /관전 중/.test(text(W)) && [...W.document.querySelectorAll('[data-a]')].every((b) => b.disabled) && !$(W, 'paAns');
        dump(W, 'pa-watch');
        ok(sawWatch, '내 차례가 아니면 관전: 같은 문제가 보이고 누를 수 없음');
        ok(W.document.querySelector('.pa-cup .pa-m.now'), '관전 화면에 대진표와 지금 경기 표시');
      }
      const qt = A1.document.querySelector('.pr-q').textContent, all = getAt('duel/party/' + cc + '/qs');
      const q = all.find((x) => qt.startsWith(x.q)) || all[0];
      const aWin = cur.a < cur.b;   // 번호가 작은 사람이 이기게
      ansP(A1, q, aWin); ansP(B1, q, !aWin);
      await waitFor(() => { const c2 = getAt('duel/party/' + cc + '/cur'); return !c2 || c2.k !== cur.k || c2.i !== cur.i || getAt('duel/party/' + cc + '/st') === 'done'; }, 5000);
    }
    ok(matches === 3, '4명 토너먼트 = 3경기 (준결승 2 · 결승 1) (' + matches + ')');
    ok(await waitFor(() => getAt('duel/party/' + cc + '/st') === 'done' && /우승했어요/.test(text(Q[0]))), '번호가 가장 작은 가온이 우승');
    dump(Q[0], 'pa-cup-end');
    await sleep(100);
    ok(getAt('duel/rec/UQ1').w === 2 && getAt('duel/rec/UQ4').l === 1 && getAt('duel/rec/UQ2').l === 2, '우승 = 승, 나머지 = 패로 전적');

    console.log('  🧮 대진표 계산');
    const br = Q[0].Party._bracket(['a', 'b', 'c', ''], {});
    ok(br.length === 2 && br[0][1].w === 'c' && br[0][1].bye, '3명이면 한 명은 부전승');
    ok(Q[0].Party._next(['a', 'b', 'c', ''], {}).k === 0 && Q[0].Party._next(['a', 'b', 'c', ''], { 0: 'a' }).a === 'a', '첫 경기 → 이긴 사람이 부전승한 사람과 결승');
    const s8 = ['p1', 'p5', 'p2', '', 'p3', '', 'p4', ''];
    ok(Q[0].Party._bracket(s8, {})[0].filter((m) => m.bye).length === 3, '5명이면 부전승이 세 짝에 하나씩 나뉨');
  }

  console.log('⑧ 🤖 봇 대결 (API 없음 · 1대1 전적에 안 들어감)');
  {
    const R = page('UR1', 'R1', { name: '9 봇친구' }); await sleep(120);
    await goDuel(R); await waitFor(() => $(R, 'duMake'));
    ok(R.document.querySelectorAll('[data-bot]').length === 3 && /아직 안 해 봤어요/.test(text(R)), '대결 홈에 봇 3단계(새싹·보통·골든벨)');
    const rec0 = JSON.stringify(getAt('duel/rec/UR1'));
    R.document.querySelector('[data-bot="easy"]').click();
    ok(await waitFor(() => R.Bot._state() && /새싹봇/.test(text(R))), '봇을 누르면 바로 시작(방·친구 필요 없음) ' + text(R).slice(0, 80));
    ok((getAt('duel/lobby/UR1') || {}).st === 'duel', '봇 대결 중에는 친구 목록에 "대결 중"');
    const st = R.Bot._state(), qs = st.qs;
    for (let i = 0; i < qs.length; i++) {
      ok(await waitFor(() => R.Bot._state() && R.Bot._state().i === i && $(R, 'boBar')), (i + 1) + '번 문제');
      if (i === 0) dump(R, 'bo-q');
      const q = qs[i], a = right(q);
      if (q.type === '단답') { $(R, 'boAns').value = a; $(R, 'boSend').click(); } else R.document.querySelector('[data-a="' + a + '"]').click();
      ok(await waitFor(() => /정답/.test(text(R)) && R.document.querySelector('.du-vs'), 6000), '  → 정답 공개(나 · 봇)');
    }
    ok(await waitFor(() => $(R, 'boAgain')), '7문제 끝나면 결과');
    dump(R, 'bo-end');
    const br = R.store('gb_bot').easy;
    ok(br && br.w + br.l + br.d === 1, '봇 기록은 이 기기에 따로 (' + JSON.stringify(br) + ')');
    ok(JSON.stringify(getAt('duel/rec/UR1')) === rec0, '1대1 전적·대결 점수(duel/rec)는 그대로');
    // 봇 정답률: 많이 뽑아 보면 난이도대로
    const hit = { easy: 0, hard: 0 };
    for (const lv of ['easy', 'hard']) for (let k = 0; k < 150; k++) { R.Bot.start(lv); if (R.Bot._plan().ok) hit[lv]++; R.Bot.stop(); }
    ok(hit.hard > hit.easy + 30, '골든벨봇이 새싹봇보다 훨씬 잘 맞힘 (150번 중 ' + hit.easy + ' / ' + hit.hard + ')');
    R.Duel.home();
    ok(await waitFor(() => $(R, 'duMake') && /이김|짐|비김/.test(text(R))), '대결 홈 봇 단추에 기록이 보임');
  }

  console.log('⑥ 등급');
  const g = A.Duel.gradeOf;
  ok(g(0)[2] === '새싹' && g(10)[2] === '도전자' && g(59)[2] === '실력자' && g(160)[2] === '골든벨 왕', '대결 점수 → 등급');

  console.log(errors.length ? '화면 오류 ' + errors.length + '개' : '화면 오류 0개');
  if (fails.length || errors.length) { console.log('❌ 실패 ' + fails.length + '개:\n - ' + fails.join('\n - ')); process.exit(1); }
  console.log('모두 통과 ✅');
  process.exit(0);
})();
