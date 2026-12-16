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
function page(uid, who) {
  const html = fs.readFileSync(path.join(ROOT, 'practice.html'), 'utf8');
  const dom = new JSDOM(html.replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, ''), { runScripts: 'dangerously', url: 'https://x.github.io/goldenbell/practice.html', pretendToBeVisual: true });
  const w = dom.window;
  w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {} });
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
  const missed = curQ(A); put(A, wrongOf(missed), missed); await sleep(30);
  ok(JSON.stringify(A.store('gb_pr_note')) === JSON.stringify([missed.id]), '틀린 문제가 오답 공책에 들어감');
  $(A, 'quit').click(); await sleep(20); $(A, 'home').click(); await sleep(20);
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
  $(A, 'duel').click(); $(B, 'duel').click();
  ok(await waitFor(() => $(A, 'duMake') && $(B, 'duMake')), '두 기기 모두 대결 홈이 뜸');
  ok(await waitFor(() => /2 나래/.test(text(A))), '대기실에 상대 이름이 보임 (A 화면에 나래)');
  dump(A, 'du-home');
  $(A, 'duMake').click();
  ok(await waitFor(() => A.document.querySelector('.du-code')), '방을 만들면 4자리 코드가 크게 보임');
  const code = Object.keys(getAt('duel/rooms'))[0];
  ok(/^\d{4}$/.test(code) && getAt('duel/rooms/' + code + '/qs').length === 7, '방에 문제 7개가 들어 있음 (' + code + ')');
  ok(!getAt('duel/lobby/UA'), '방에 들어가면 대기실 명단에서 빠짐');
  dump(A, 'du-wait');
  $(B, 'duCode').value = '0000'; $(B, 'duJoin').click(); await sleep(60);
  ok(/없거나/.test(text(B)), '없는 코드는 안내만');
  $(B, 'duCode').value = code; $(B, 'duJoin').click();
  ok(await waitFor(() => getAt('duel/rooms/' + code + '/st') === 'play'), '친구가 들어오면 바로 시작');
  // 셋째 기기는 못 들어감
  const C = page('UC', 'C'); C.store('gb_name', '3 다솜'); await sleep(60); C.PR.home(); await sleep(20); $(C, 'duel').click(); await waitFor(() => $(C, 'duJoin'));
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
  ok(await waitFor(() => A.document.querySelector('[data-ch="UB"]')), '대기실의 친구 옆에 [대결 신청]');
  A.document.querySelector('[data-ch="UB"]').click();
  ok(await waitFor(() => $(B, 'duAcc')), 'B 화면에 "대결을 신청했어요" 알림');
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

  console.log('④ 등급');
  const g = A.Duel.gradeOf;
  ok(g(0)[2] === '새싹' && g(10)[2] === '도전자' && g(59)[2] === '실력자' && g(160)[2] === '골든벨 왕', '대결 점수 → 등급');

  console.log(errors.length ? '화면 오류 ' + errors.length + '개' : '화면 오류 0개');
  if (fails.length || errors.length) { console.log('❌ 실패 ' + fails.length + '개:\n - ' + fails.join('\n - ')); process.exit(1); }
  console.log('모두 통과 ✅');
  process.exit(0);
})();
