// 진행 1 + 학생 3을 가짜 Firebase로 붙여 전체 흐름을 돌려 보는 시험. 실행: npm i jsdom && node tools/sim.test.js (오류 0이어야 함)
const { JSDOM } = require('jsdom');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
// ── 가짜 Firebase (모든 페이지가 공유) ──
const DB = { data: {}, subs: [] };
const segs = p => String(p || '').split('/').filter(Boolean);
function getAt(p) { let n = DB.data; for (const s of segs(p)) { if (n == null || typeof n !== 'object') return null; n = n[s]; } return n === undefined ? null : JSON.parse(JSON.stringify(n)); }
function clean(o) { if (o && typeof o === 'object') { for (const k of Object.keys(o)) { o[k] = clean(o[k]); if (o[k] == null || (typeof o[k] === 'object' && !Object.keys(o[k]).length)) delete o[k]; } } return o; }
function resolveTs(v) { if (v && typeof v === 'object') { if (v['.sv'] === 'timestamp') return Date.now(); const o = Array.isArray(v) ? {} : {}; Object.keys(v).forEach(k => o[k] = resolveTs(v[k])); return o; } return v; }
function setAt(p, v) { const s = segs(p); v = resolveTs(JSON.parse(JSON.stringify(v === undefined ? null : v))); if (!s.length) { DB.data = v || {}; return; } let n = DB.data; for (let i = 0; i < s.length - 1; i++) { if (!n[s[i]] || typeof n[s[i]] !== 'object') n[s[i]] = {}; n = n[s[i]]; } if (v == null) delete n[s[s.length - 1]]; else n[s[s.length - 1]] = v; }
let pending = false;
function fire() { if (pending) return; pending = true; setTimeout(() => { pending = false; clean(DB.data); DB.subs.forEach(s => { const v = JSON.stringify(getAt(s.p)); if (v !== s.last) { s.last = v; try { s.cb(JSON.parse(v)); } catch (e) { console.error('LISTENER ERR', s.who, s.p, e); errors.push(e); } } }); }, 5); }
const errors = [];
function makeFB(uid, who) {
  // 진짜 SDK처럼 거부: 빈 경로, 금지 글자, undefined 값, 한 update 안에서 겹치는 경로
  const bad = (p) => { if (typeof p !== 'string') throw new Error('path not string'); if (p !== '' && segs(p).some(x => /[.#$\[\]]/.test(x))) throw new Error('invalid path: ' + p); };
  const noUndef = (v, where) => { if (v === undefined) throw new Error('undefined value at ' + where); if (v && typeof v === 'object') Object.keys(v).forEach(k => { if (/[.#$\/\[\]]/.test(k) && k !== '.sv') throw new Error('invalid key ' + k); noUndef(v[k], where + '/' + k); }); };
  const strictPath = (p) => { bad(p); if (p === '') throw new Error('child failed: path argument was an invalid path = ""'); };
  return { uid, fbParam: '', offset: 0, connected: true, now: () => Date.now(),
    on: (p, cb) => { strictPath(p); const s = { p, cb, last: undefined, who }; DB.subs.push(s); fire(); return () => { DB.subs = DB.subs.filter(x => x !== s); }; },
    get: async p => { strictPath(p); return getAt(p); }, set: async (p, v) => { strictPath(p); noUndef(v, p); setAt(p, v); fire(); }, update: async (p, o) => { if (p !== '') strictPath(p); const ks = Object.keys(o); ks.forEach(k => { bad(k); noUndef(o[k], k); }); ks.forEach(a => ks.forEach(b => { if (a !== b && (b + '/').startsWith(a + '/')) throw new Error('Path ' + a + ' is an ancestor of ' + b); })); Object.keys(o).forEach(k => setAt(segs(p).concat(segs(k)).join('/'), o[k])); fire(); },
    remove: async p => { strictPath(p); setAt(p, null); fire(); }, ts: () => ({ '.sv': 'timestamp' }), onConnected() {} };
}
function page(file, uid, who, search) {
  let html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const dom = new JSDOM(html.replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, ''), { runScripts: 'dangerously', url: 'https://x.github.io/goldenbell/' + file + (search || ''), pretendToBeVisual: true });
  const w = dom.window;
  w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {} });
  w.AudioContext = undefined; w.confirm = () => true; w.prompt = () => w.__prompt; w.CSS = { escape: s => String(s).replace(/"/g, '\\"') };
  w.console = Object.assign(Object.create(console), { error: (...a) => { console.error('PAGE ERR', who, ...a); errors.push(a[0]); } }); w.navigator.clipboard = { writeText: async () => {} };
  w.addEventListener('error', e => { console.error('WINDOW ERR', who, e.error); errors.push(e.error); });
  const srcs = [...html.matchAll(/<script src="(js\/[^"]+|data\/[^"]+)"><\/script>/g)].map(m => m[1]);
  for (const s of srcs) { const el = w.document.createElement('script'); el.textContent = fs.readFileSync(path.join(ROOT, s.split('?')[0]), 'utf8'); w.document.body.appendChild(el); }
  w.FB = makeFB(uid, who); w.__fbResolve(w.FB);
  return w;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const txt = (w, id) => (w.document.getElementById(id) || {}).textContent || '';
(async () => {
  // 비밀번호 가짜: 규칙 없음 → isHostNow 항상 true
  const H = page('host.html', 'HOST', 'host');
  await sleep(100);
  H.document.getElementById('newRoom').value = '5학년 1반';
  await H.createRoom(); await sleep(100);
  const code = Object.keys(getAt('roomMeta'))[0];
  console.log('room', code, getAt('rooms/' + code + '/live').status);
  const S = ['A', 'B', 'C'].map((n, i) => { const w = page('index.html', 'U' + n, 'stu' + n, '?r=' + code); return w; });
  for (const [i, w] of S.entries()) { w.document.getElementById('name').value = (i + 1) + ' 학생' + 'ABC'[i]; await w.join(); }
  await sleep(150);
  console.log('roster', Object.values(getAt('rooms/' + code + '/roster')).map(x => x.n), 'stats', Object.keys(getAt('rooms/' + code + '/stats') || {}).length);
  console.log('host chips:', txt(H, 'chips'));
  // 개인전 탈락제 3문제
  H.document.getElementById('cnt하').value = 2; H.document.getElementById('cnt중').value = 1; H.document.getElementById('cnt상').value = 0; H.saveCfg();
  await H.startGame(); await sleep(100);
  console.log('status', getAt('rooms/' + code + '/live/status'), 'total', getAt('rooms/' + code + '/live/total'), 'stu:', txt(S[0], 'main').slice(0, 40));
  for (let k = 0; k < 3; k++) {
    await H.act('hostNext'); await sleep(80);
    const live = getAt('rooms/' + code + '/live');
    // 카운트다운 건너뛰기
    setAt('rooms/' + code + '/live/startAt', Date.now() - 10); fire(); await sleep(60);
    const q = H.Bank.get(live.qids[live.idx]);
    const right = q.type === '객관식' ? String(q.a) : q.a, wrong = q.type === 'OX' ? (q.a === 'O' ? 'X' : 'O') : q.type === '객관식' ? String((+q.a % 4) + 1) : '틀린답';
    await S[0].send(right); await S[1].send(k === 1 ? right.replace(/ /g, '') + ' ' : wrong); // B: 1번은 틀림
    if (q.type === '단답') await S[2].send(right + '요'); else await S[2].send(right);
    await sleep(60);
    console.log(' Q' + (k + 1), q.type, q.diff, 'ans=', right, '| host sub:', txt(H, 'subCount'), '| A state:', txt(S[0], 'state').slice(0, 12));
    await H.act('hostReveal'); await sleep(80);
    const rv = getAt('rooms/' + code + '/live/rv');
    console.log('   reveal correct', rv.correct, 'wrong', rv.wrong, 'outNow', rv.outNow || [], 'saved', rv.allWrongSaved, '| C:', txt(S[2], 'main').slice(0, 20));
    if (q.type === '단답') { const g = Object.values(rv.groups || {}).findIndex(g => !g.ok && g.key !== '(미제출)' && g.text.endsWith('요')); if (g >= 0) { await H.acceptAns(g); await sleep(60); console.log('   accepted ->', getAt('rooms/' + code + '/live/rv').correct, 'alts saved', getAt('bank/alts')); } }
    if (k === 0) { await H.act('hostRevive'); await sleep(60); console.log('   revive alive=', Object.values(getAt('rooms/' + code + '/stats')).map(s => s.alive)); }
  }
  await H.act('hostNext'); await sleep(120);
  console.log('final status', getAt('rooms/' + code + '/live/status'), '| host:', txt(H, 'stage').slice(0, 60), '| B:', txt(S[1], 'main').slice(0, 30));
  console.log('results', JSON.stringify(getAt('results/' + code)).slice(0, 200));
  console.log('used', Object.keys(getAt('used/' + code)).length, 'meta', JSON.stringify(getAt('roomMeta/' + code)));
  // 팀전: 배치고사 → 팀 발표 → 리더 이름 → 확정 → 본게임
  await H.act('hostNewGame'); await sleep(80);
  await H.act('hostSetTeams', true, 2, false); await sleep(80);
  H.document.getElementById('plCnt') && (H.document.getElementById('plCnt').value = 3); H.saveTeamOpts();
  await H.startPlacement(); await sleep(80);
  console.log('placement', getAt('rooms/' + code + '/live/phase'), getAt('rooms/' + code + '/live/total'));
  for (let k = 0; k < 3; k++) {
    await H.act('hostNext'); await sleep(60); setAt('rooms/' + code + '/live/startAt', Date.now() - 10); fire(); await sleep(40);
    const live = getAt('rooms/' + code + '/live'); const q = H.Bank.get(live.qids[live.idx]);
    await S[0].send(q.type === '객관식' ? String(q.a) : q.a); if (k > 0) await S[1].send(q.type === '객관식' ? String(q.a) : q.a);
    await sleep(40); await H.act('hostReveal'); await sleep(60);
  }
  await H.act('hostNext'); await sleep(150);
  const L = getAt('rooms/' + code + '/live'), st = getAt('rooms/' + code + '/stats');
  console.log('teams status', L.status, 'spread', L.teamSpread, 'asg', Object.entries(st).map(([u, s]) => u + ':' + s.t + ':pl' + s.pl).join(' '), 'leaders', Object.values(L.teams).map(t => t.leader));
  const leaderUid = L.teams.t1.leader, LW = S.find(w => w.FB.uid === leaderUid);
  console.log('leader screen has input:', !!LW.document.getElementById('tname'));
  LW.document.getElementById('tname').value = '번개독수리'; await LW.saveTeamName(); await sleep(120);
  console.log('team name ->', getAt('rooms/' + code + '/live/teams/t1'));
  await H.reshuffle(); await sleep(80);
  await H.act('hostConfirmTeams'); await sleep(80);
  H.document.getElementById('cnt하').value = 1; H.document.getElementById('cnt중').value = 1; H.document.getElementById('cnt상').value = 0; H.saveCfg();
  await H.startGame(); await sleep(80);
  for (let k = 0; k < 2; k++) {
    await H.act('hostNext'); await sleep(60); setAt('rooms/' + code + '/live/startAt', Date.now() - 10); fire(); await sleep(40);
    const live = getAt('rooms/' + code + '/live'); const q = H.Bank.get(live.qids[live.idx]);
    await S[2].send(q.type === '객관식' ? String(q.a) : q.a); await sleep(40); await H.act('hostReveal'); await sleep(60);
    console.log(' team reveal teams:', JSON.stringify(getAt('rooms/' + code + '/live/rv/teams')), '| C line:', (S[2].document.querySelector('.mytm') || {}).textContent);
  }
  await H.act('hostNext'); await sleep(150);
  console.log('team final:', txt(H, 'stage').slice(0, 50), '| A:', txt(S[0], 'main').slice(0, 30));
  // 팀 고르기 입장 + 강퇴
  await H.act('hostNewGame'); await sleep(60); await H.act('hostSetTeams', true, 3, true); await sleep(80);
  console.log('pick screen A:', txt(S[0], 'main').slice(0, 20));
  // 리더가 다른 팀으로 옮겨진 뒤 팀 설정 바꾸기 + 학생이 팀 고르기 (겹치는 경로 쓰기 시험)
  const LL = getAt('rooms/' + code + '/live/teams');
  const lead1 = LL.t1.leader; if (lead1) { await H.act('hostMovePlayer', lead1, 't2'); await sleep(60); setAt('rooms/' + code + '/live/teams/t1/leader', lead1); fire(); await sleep(60); }
  await H.act('hostSetTeams', true, 3, true); await sleep(80);
  console.log('t1 leader after toggle:', JSON.stringify(getAt('rooms/' + code + '/live/teams/t1/leader')));
  await S[1].pickTeam('t3'); await sleep(120);
  console.log('B picked ->', getAt('rooms/' + code + '/stats/UB/t'));
  // 학생 A 강퇴
  await H.act('hostKick', 'UA'); await sleep(100);
  console.log('kicked A:', txt(S[0], 'main').slice(0, 20));
  // 문제 추가
  H.openAdd(); const d = H.document; d.getElementById('aSub').value = '1-1'; d.getElementById('aLes').value = '① 구석기'; d.getElementById('aQ').value = '테스트 문제?'; d.getElementById('aA').value = '정답'; await H.saveAdd(); await sleep(60);
  console.log('custom bank', Object.keys(getAt('bank/custom') || {}), H.Bank.all().length);
  // 방 삭제 → 학생 화면
  await H.deleteRoom(code); await sleep(120);
  console.log('room deleted, B:', txt(S[1], 'main').slice(0, 12));
  console.log('ERRORS:', errors.length);
  process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
