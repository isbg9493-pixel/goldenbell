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
  w.AudioContext = undefined; w.confirm = () => true; w.prompt = () => w.__prompt; w.AK = { confirm: async () => true, prompt: async () => w.__prompt, alert: async () => {} };   // 앱 안 확인 창(appkit.js) 대역 — 늘 '예' w.CSS = { escape: s => String(s).replace(/"/g, '\\"') };
  w.console = Object.assign(Object.create(console), { error: (...a) => { console.error('PAGE ERR', who, ...a); errors.push(a[0]); } }); w.navigator.clipboard = { writeText: async () => {} };
  w.addEventListener('error', e => { console.error('WINDOW ERR', who, e.error); errors.push(e.error); });
  const srcs = [...html.matchAll(/<script src="(js\/[^"]+|data\/[^"]+)"><\/script>/g)].map(m => m[1]);
  for (const s of srcs) { const el = w.document.createElement('script'); el.textContent = fs.readFileSync(path.join(ROOT, s.split('?')[0]), 'utf8'); w.document.body.appendChild(el); }
  w.FB = makeFB(uid, who); w.__fbResolve(w.FB);
  return w;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const txt = (w, id) => (w.document.getElementById(id) || {}).textContent || '';
// 화면 사진용: DUMP=폴더 를 주면 그 순간의 화면을 HTML 로 남긴다 (스크립트 없이 CSS 만으로 다시 그려 봄 → 크롬으로 찍기)
const dump = (w, name) => {
  if (!process.env.DUMP) return;
  fs.mkdirSync(process.env.DUMP, { recursive: true });
  const h = '<!doctype html>' + w.document.documentElement.outerHTML.replace(/<script[\s\S]*?<\/script>/g, '').replace(/href="css\//g, 'href="' + path.join(ROOT, 'css') + '/');
  fs.writeFileSync(path.join(process.env.DUMP, name + '.html'), h);
};
(async () => {
  // 비밀번호 가짜: 규칙 없음 → isHostNow 항상 true
  const H = page('host.html', 'HOST', 'host');
  await sleep(100);
  H.document.getElementById('newRoom').value = '5학년 1반';
  await H.createRoom(); await sleep(100);
  const code = Object.keys(getAt('roomMeta'))[0];
  console.log('room', code, getAt('rooms/' + code + '/live').status);
  const S = ['A', 'B', 'C'].map((n, i) => { const w = page('index.html', 'U' + n, 'stu' + n, '?r=' + code); return w; });
  await sleep(60); dump(S[0], 's-join');
  for (const [i, w] of S.entries()) { w.document.getElementById('name').value = (i + 1) + ' 학생' + 'ABC'[i]; await w.join(); if (i === 0) console.log('join without char ->', txt(w, 'joinErr')); w.pickG(i % 2 ? 'f' : 'm'); await w.join(); }
  await sleep(150);
  console.log('roster', Object.values(getAt('rooms/' + code + '/roster')).map(x => x.n), 'stats', Object.keys(getAt('rooms/' + code + '/stats') || {}).length);
  console.log('host chips:', txt(H, 'chips'));
  dump(H, 'h-lobby'); dump(S[0], 's-lobby');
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
    dump(S[0], 's-question' + k); if (k === 0) { dump(H, 'h-question'); dump(S[0], 's-question'); }
    console.log(' Q' + (k + 1), q.type, q.diff, 'ans=', right, '| host sub:', txt(H, 'subCount'), '| A state:', txt(S[0], 'state').slice(0, 12));
    if (k === 0) {   // 🙌 모두 냈으면 마감 전이라도 저절로 정답 공개
      if (!/모두 냈어요/.test(txt(H, 'subCount'))) errors.push('모두 냈는데 자동 공개 안내가 없음');
      await sleep(1700);
      if (getAt('rooms/' + code + '/live/status') !== 'reveal') errors.push('모두 냈는데 자동 공개가 안 됨');
      console.log('   all-in auto reveal ->', getAt('rooms/' + code + '/live/status'));
    } else { await H.act('hostReveal'); await sleep(80); }
    const rv = getAt('rooms/' + code + '/live/rv');
    dump(S[1], 's-reveal' + k); if (k === 0) dump(H, 'h-reveal');
    console.log('   reveal correct', rv.correct, 'wrong', rv.wrong, 'outNow', rv.outNow || [], 'saved', rv.allWrongSaved, '| C:', txt(S[2], 'main').slice(0, 20));
    if (q.type === '단답') { const g = Object.values(rv.groups || {}).findIndex(g => !g.ok && g.key !== '(미제출)' && g.text.endsWith('요')); if (g >= 0) { await H.acceptAns(g); await sleep(60); console.log('   accepted ->', getAt('rooms/' + code + '/live/rv').correct, 'alts saved', getAt('bank/alts')); } }
    if (k === 0) { await H.act('hostRevive'); await sleep(60); console.log('   revive alive=', Object.values(getAt('rooms/' + code + '/stats')).map(s => s.alive)); }
  }
  await H.act('hostNext'); await sleep(120);
  dump(H, 'h-final'); dump(S[0], 's-final'); dump(S[1], 's-final-out');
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
  // ── 문제은행: 붙여넣기(TSV) 가져오기 — 지저분한 입력도 받아야 한다 ──
  H.openBank('up');
  const tsv = ['과목\t단원\t차시\t난이도\t유형\t문제\t보기1\t보기2\t보기3\t보기4\t정답\t인정답안\t해설\t그림',
    '수학\t1. 분수\t① 나눗셈\t쉬움\t\t3/4 ÷ 1/4 은?\t\t\t\t\t3\t3개\t해설\t',
    '수학\t1. 분수\t① 나눗셈\t어려움\t\t1/2는 0.5와 같다\t\t\t\t\to\t\t\t',
    '수학\t1. 분수\t② 곱셈\t2\t선다형\t가장 큰 수는?\t1/2\t2/3\t3/4\t1/4\t③\t\t\t',
    '수학\t1. 분수\t② 곱셈\t\t\t보기 글자로 정답\t사과\t배\t감\t\t배\t\t\thttps://example.com/a.png',
    '수학\t\t\t\t객관식\t보기 모자람\t하나\t\t\t\t1\t\t\t',
    '\t1. 분수\t\t\t\t과목 없음\t\t\t\t\t답\t\t\t',
    '수학\t1. 분수\t① 나눗셈\t쉬움\t\t3/4 ÷ 1/4 은?\t\t\t\t\t3\t\t\t',
    '"상식"\t"나라"\t"국기"\t중\t단답\t"줄바꿈이\n있는 문제"\t\t\t\t\t대한민국\t한국\t\tftp://bad'].join('\n');
  H.document.getElementById('impText').value = tsv; H.impPaste();
  const impSt = H.Imp.rows.map(r => r.st + (r.errs.length ? '(' + r.errs.join('/') + ')' : ''));
  console.log('import preview:', impSt.join(' | '));
  console.log('  types:', H.Imp.rows.filter(r => r.st === 'new').map(r => r.q.id + ':' + r.q.type + ':' + r.q.diff + ':' + r.q.a).join(' '));
  console.log('  msg:', txt(H, 'impMsg'));
  await H.impSave(); await sleep(100);
  console.log('  saved custom:', Object.keys(getAt('bank/custom')).length, 'bank total', H.Bank.all().length);
  // 같은 걸 또 붙여 넣으면 전부 중복으로 빠져야 한다
  H.document.getElementById('impText').value = tsv; H.impPaste();
  console.log('  re-paste:', H.Imp.rows.map(r => r.st).join(','));
  // 엑셀 파일 경로: SheetJS로 양식 모양 파일을 만들어 읽기 (예시·작성 안내 시트는 건너뛰어야 함)
  const X = require('xlsx'); H.XLSX = X;
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([H.IMP_COLS]), '문제');
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([H.IMP_COLS, ['', '과학', '', '1단원', '', '하', '', '예시는 안 올라감', '', '', '', '', 'O']]), '예시');
  try { H.pickSheet(X, wb); console.log('  empty 문제 sheet: NOT rejected?!'); } catch (e) { console.log('  empty 문제 sheet ->', e.message.slice(0, 30)); }
  X.utils.sheet_add_aoa(wb.Sheets['문제'], [['', '과학', '생물', '2. 생물과 환경', '① 생태계', '중', 'OX', '분해자는 죽은 생물을 분해한다.', '', '', '', '', 'O', '', '해설', '', '', '', ''], ['1-1-001', '사회', '역사퀴즈', '1-1', '① 구석기', '하', 'OX', '고친 문제 글', '', '', '', '', 'X', '', '', '', '', '', '']], { origin: 'A2' });
  const buf = X.write(wb, { type: 'array', bookType: 'xlsx' });
  const fakeFile = { name: '문제.xlsx', arrayBuffer: async () => buf, text: async () => '' };
  await H.impFile({ files: [fakeFile], value: '' }); await sleep(50);
  console.log('  xlsx preview:', H.Imp.rows.map(r => r.st + ':' + r.q.id).join(' '), '|', txt(H, 'impMsg').slice(0, 60));
  await H.impSave(); await sleep(100);
  const over = H.Bank.get('1-1-001'); console.log('  override 1-1-001 ->', over.q, over.a, over.over);
  // 목록: 기본 문제 숨기기, 고친 문제 원래대로, 과목 지우기
  H.bankTab('list'); await sleep(20);
  dump(H, 'h-banklist');
  console.log('  list rows:', H.document.querySelectorAll('#blBody tr').length, '| count:', txt(H, 'blCount'));
  await H.blToggle('1-1-002'); await sleep(60); console.log('  hide built-in 1-1-002 use=', H.Bank.get('1-1-002').use);
  await H.blDelete('1-1-001', 1); await sleep(60); console.log('  restore 1-1-001 ->', H.Bank.get('1-1-001').q.slice(0, 15), H.Bank.get('1-1-001').src);
  // 기본 문제 지우기 → 지운 기본 문제 목록 → 되살리기
  await H.blDelete('1-1-003'); await sleep(60);
  if (H.Bank.get('1-1-003') || !H.Bank.gone().some(q => q.id === '1-1-003')) throw new Error('기본 문제 지우기 실패');
  H.document.getElementById('blGone').checked = true; H.renderBankList();
  console.log('  delete built-in 1-1-003 -> gone', H.Bank.gone().length, '| list:', txt(H, 'blCount'));
  await H.blRestore('1-1-003'); await sleep(60);
  H.document.getElementById('blGone').checked = false; H.renderBankList();
  if (!H.Bank.get('1-1-003')) throw new Error('되살리기 실패');
  console.log('  restore built-in 1-1-003 ->', H.Bank.get('1-1-003').src);
  // 🙈 학생 혼자 연습·대결에서 숨길 과목·단원 (2026-12-18)
  H.Hd.wait = 0; H.bankTab('hide'); await sleep(80);
  const hdG = [...H.document.querySelectorAll('details.hd-grp')];
  if (!hdG.length || hdG.some(d => d.open)) throw new Error('숨기기 탭: 과목이 접혀 있어야 함');
  const g0 = hdG[0].dataset.g, sub0 = H.document.querySelector('[data-hs^="' + g0 + '|"]');
  sub0.checked = true; sub0.dispatchEvent(new H.Event('change')); await sleep(120);
  if (getAt('bank/practiceHide') !== sub0.dataset.hs || getAt('practice/hide') !== sub0.dataset.hs) throw new Error('단원 숨기기 저장 실패: ' + getAt('bank/practiceHide') + ' / ' + getAt('practice/hide'));
  const gchk = H.document.querySelector('[data-hg="' + g0 + '"]'); gchk.checked = true; gchk.dispatchEvent(new H.Event('change')); await sleep(120);
  if (getAt('bank/practiceHide') !== g0 || getAt('practice/hide') !== g0) throw new Error('과목 전체 숨기기 저장 실패');
  if (![...H.document.querySelectorAll('[data-hs^="' + g0 + '|"]')].every(c => c.checked && c.disabled)) throw new Error('과목 전체면 단원 칸이 모두 체크·잠김');
  H.document.querySelector('details.hd-grp').open = true; dump(H, 'h-hide');
  console.log('  hide tab:', txt(H, 'hdSum'));
  await H.setPracticeOpen(false); await sleep(120);
  if (getAt('practice/hide') !== g0 || getAt('practice/custom')) throw new Error('내 문제를 닫아도 숨긴 범위는 학생 쪽에 남아야 함');
  await H.setPracticeOpen(true); await sleep(120);
  H.Hd.set = {}; H.drawHide(); H.saveHide(); await sleep(120);
  if (getAt('bank/practiceHide') || getAt('practice/hide')) throw new Error('모두 다시 보이기 실패');
  console.log('  hide: 단원·과목 숨기기 → practice/hide, 내 문제 닫아도 유지, 모두 보이기 OK');
  // 새 과목(수학)으로 실제 게임
  await H.act('hostNewGame'); await sleep(60); await H.act('hostSetTeams', false, 0, false); await sleep(80);
  const det = [...H.document.querySelectorAll('details.sgrp')].map(d => d.dataset.g + (d.open ? '(열림)' : ''));
  console.log('  scope groups:', det.join(', '));
  H.document.querySelectorAll('[data-les]').forEach(c => c.checked = c.dataset.les.startsWith('수학|')); H.saveCfg();
  H.document.getElementById('cnt하').value = 2; H.document.getElementById('cnt중').value = 2; H.document.getElementById('cnt상').value = 1; H.saveCfg();
  H.document.querySelectorAll('[data-les]').forEach(c => c.checked = !c.dataset.les.startsWith('과학|')); H.document.getElementById('mix').value = 'even'; H.saveCfg();
  console.log('  mixInfo:', txt(H, 'mixInfo'), '| chips:', [...H.document.querySelectorAll('.qchip')].map(b => b.textContent + (b.classList.contains('on') ? '●' : b.classList.contains('part') ? '◐' : '○')).join(' '));
  H.toggleSubj('사회|역사퀴즈'); console.log('  after toggle 사회 off:', txt(H, 'mixInfo'));
  await H.startGame(); await sleep(80);
  const L2 = getAt('rooms/' + code + '/live'); console.log('  math game qids:', Object.values(L2.qids).join(','));
  for (let k = 0; k < Object.values(L2.qids).length; k++) {
    await H.act('hostNext'); await sleep(50); setAt('rooms/' + code + '/live/startAt', Date.now() - 10); fire(); await sleep(40);
    const lv = getAt('rooms/' + code + '/live'), q = H.Bank.get(lv.qids[lv.idx]);
    if (q.img) console.log('  img shown host:', !!H.document.querySelector('.qimg'), 'student:', !!S[1].document.querySelector('.qimg'));
    await S[1].send(q.type === '단답' ? (q.alts[0] || q.a) : q.a); await sleep(40); await H.act('hostReveal'); await sleep(50);
    const rv = getAt('rooms/' + code + '/live/rv'); if (!rv.correct) console.log('  !! B wrong on', q.id, q.type, q.a);
  }
  await H.act('hostNext'); await sleep(100);
  console.log('  math final B ok:', getAt('rooms/' + code + '/stats/UB/ok'));
  // 💰 학급 명단 입장 + MKL 주기 (체크보드 쪽은 가짜 hub)
  await H.act('hostNewGame'); await sleep(80);
  await H.FB.update('rooms/' + code, { cls: { s01: { no: 1, n: '가나' }, s02: { no: 2, n: '다라' }, s03: { no: 3, n: '마바' }, s04: { no: 4, n: '사아' } } }); await sleep(120);
  console.log('  mkl panel:', txt(H, 'mklPanel').slice(0, 40));
  console.log('  B sees link pick:', !!S[1].document.querySelector('.cgrid'));
  await S[1].linkHs('s02'); await sleep(60); await S[2].linkHs('s03'); await sleep(60);
  console.log('  roster hs', Object.values(getAt('rooms/' + code + '/roster')).map(r => r.hs || '-').join(','), '| claim', JSON.stringify(getAt('rooms/' + code + '/claim')));
  const D = page('index.html', 'UD', 'stuD', '?r=' + code); await sleep(150);
  console.log('  new student name input hidden:', D.document.getElementById('name').classList.contains('hidden'), '| s02 disabled:', !![...D.document.querySelectorAll('#clsPick .cbtn')].find(b => b.textContent.includes('다라') && b.disabled));
  await D.join(); console.log('  join w/o pick ->', txt(D, 'joinErr'));
  D.pickHs('s04'); D.pickG('f'); await D.join(); await sleep(100);
  console.log('  D roster', JSON.stringify(getAt('rooms/' + code + '/roster/UD')), '| claim s04', getAt('rooms/' + code + '/claim/s04'));
  H.document.getElementById('cnt하').value = 1; H.document.getElementById('cnt중').value = 0; H.document.getElementById('cnt상').value = 0; H.document.getElementById('mode').value = 'score'; H.document.getElementById('fillUsed').checked = true; H.saveCfg();
  await H.startGame(); await sleep(80); console.log('  mkl game status', getAt('rooms/' + code + '/live/status'), txt(H, 'toast'));
  await H.act('hostNext'); await sleep(50); setAt('rooms/' + code + '/live/startAt', Date.now() - 10); fire(); await sleep(40);
  { const lv = getAt('rooms/' + code + '/live'), q = H.Bank.get(lv.qids[lv.idx]); const right = q.type === '객관식' ? String(q.a) : q.a; await S[2].send(right); await D.send(right); await S[1].send('틀린답'); }
  await sleep(40); await H.act('hostReveal'); await sleep(60); await H.act('hostNext'); await sleep(120);
  const plan = H.mklPlan(); console.log('  mkl plan:', plan.map(r => r.n + ':' + r.amt + '(' + r.why + ')').join(' | '));
  const calls = []; H.MKL.hub = { teacherEarn: async (sid, app, amt, why, ref) => { calls.push([sid, app, amt, ref]); return { got: amt, reason: 'ok' }; } }; H.MKL.teacher = true;
  await H.mklOpen(); dump(H, 'h-mkl'); console.log('  modal rows:', H.document.querySelectorAll('#mklModal input').length);
  await H.mklSend(); await sleep(60);
  console.log('  mkl sent:', JSON.stringify(calls), '| mklSent', JSON.stringify(getAt('rooms/' + code + '/mklSent')), '| btn', txt(H, 'mklSend'));
  await H.act('hostNewGame'); await sleep(60); await H.act('hostKick', 'UD'); await sleep(60);
  console.log('  kick frees claim s04:', getAt('rooms/' + code + '/claim/s04'));
  // 방 삭제 → 학생 화면
  await H.deleteRoom(code); await sleep(120);
  console.log('room deleted, B:', txt(S[1], 'main').slice(0, 12));
  console.log('ERRORS:', errors.length);
  process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
