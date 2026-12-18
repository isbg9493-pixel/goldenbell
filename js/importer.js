/**
 * 도전! 골든벨 — 문제은행 창 (진행 화면만 쓴다)
 *
 * 탭 세 개
 *   📤 엑셀로 올리기 : 양식(.xlsx) 내려받기 → 채워서 올리기(또는 시트에서 복사해 붙여 넣기) → 미리보기 → 저장
 *   ✏️ 한 문제 추가 : host.js의 saveAdd() (원래 [문제 추가] 창)
 *   📋 문제 목록     : 과목별 보기·검색, 숨기기/보이기, 지우기(기본 문제도 — 되살리기 가능), 엑셀로 내보내기
 *
 * 저장 위치: Firebase bank/custom/{ID}. 기본 문제(data/questions.js)와 ID가 같으면 그 문제를 덮어쓴다.
 * 열은 '머리글 이름'으로 찾는다 → 열 순서가 달라도, 필요 없는 열이 섞여 있어도 된다.
 * 엑셀 읽기·쓰기는 SheetJS(xlsx)를 처음 필요할 때 CDN에서 불러온다.
 */
'use strict';
var XLSX_URL = 'vendor/xlsx.full.min.js';   // SheetJS 0.18.5 — 저장소 안 파일(학교망이 외부 주소를 막아도 열리게, 2026-12-16)
/* 양식 열 (보이는 순서) */
var IMP_COLS = ['ID', '과목', '분류', '단원', '차시', '난이도', '유형', '문제', '보기1', '보기2', '보기3', '보기4', '정답', '인정답안', '해설', '쪽', '그림', '사용', '배움주제'];
/* 머리글 → 필드 (띄어쓰기·괄호 설명은 지우고 비교) */
var IMP_ALIAS = {
  id: ['id', '번호', '문제id', '문항id'], subj: ['과목', '교과'], cat: ['분류', '영역', '종류', '카테고리'],
  sub: ['단원', '소단원', '대단원', '단원명'], les: ['차시', '주제', '소주제', '차시주제', '학습주제'],
  diff: ['난이도', '수준'], type: ['유형', '문제유형', '문항유형'], q: ['문제', '질문', '문항', '발문'],
  c1: ['보기1', '선택지1', '①'], c2: ['보기2', '선택지2', '②'], c3: ['보기3', '선택지3', '③'], c4: ['보기4', '선택지4', '④'],
  a: ['정답', '답'], alts: ['인정답안', '다른정답', '인정답', '정답인정'], exp: ['해설', '풀이', '설명'],
  page: ['쪽', '페이지', '교과서쪽'], img: ['그림', '이미지', '사진', '그림주소', '이미지주소'], use: ['사용', '출제'],
  topic: ['배움주제', '성취기준', '학습목표']
};
var Imp = { rows: [], tab: 'up' };

function loadXLSX() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return new Promise(function (res, rej) {
    var s = document.createElement('script'); s.src = XLSX_URL;
    s.onload = function () { res(window.XLSX); };
    s.onerror = function () { rej(new Error('엑셀 도구를 불러오지 못했어요. 인터넷을 확인해 주세요.')); };
    document.head.appendChild(s);
  });
}

/* ════════════ 창 열기·탭 ════════════ */
function openBank(tab) {
  $('bankModal').classList.remove('hidden');
  bankTab(tab || Imp.tab || 'up');
}
function closeBank() { $('bankModal').classList.add('hidden'); }
function bankTab(t) {
  Imp.tab = t;
  ['up', 'add', 'list', 'hide'].forEach(function (x) {
    $('bt_' + x).classList.toggle('on', x === t);
    $('bp_' + x).classList.toggle('hidden', x !== t);
  });
  if (t === 'add') openAdd();
  if (t === 'list') renderBankList();
  if (t === 'hide') renderHide();
}
/** 저장 뒤 문제은행 다시 읽기 (대기실이면 범위도 새로) */
async function reloadBank() {
  var b = (await FB.get('bank')) || {};
  var r = Bank.load(b.custom, b.alts);
  syncPractice(b);
  if (typeof V !== 'undefined' && V && V.status === 'lobby' && $('scope')) loadScope();
  return r;
}

/* ════════════ 🔔 혼자 연습에 내 문제 열기 ════════════
 * 학생 혼자 연습(practice.html)은 bank 를 못 읽는다(교사만) → 선생님 기기가 practice/{custom, alts} 에 사본을 둔다(누구나 읽기).
 * 문제를 올리거나 고칠 때마다(reloadBank)·로그인할 때 자동으로 맞춘다. bank/practiceOff = true 면 내 문제 사본을 지운다.
 * 🙈 숨긴 범위(bank/practiceHide)는 내 문제를 닫아도 기본 문제에 적용돼야 하므로 practice/hide 로 늘 함께 보낸다(2026-12-18).
 * 주의: 연습에서 채점하려면 정답도 함께 가야 해서, 열어 둔 문제의 정답은 학생 기기에서도 볼 수 있다. */
async function syncPractice(b) {
  try {
    var off = b.practiceOff === true;
    if ($('prOpen')) $('prOpen').checked = !off;
    var hide = typeof b.practiceHide === 'string' && b.practiceHide ? b.practiceHide : null;
    if (off) {
      if (hide) await FB.set('practice', { hide: hide, at: FB.ts() }); else await FB.remove('practice');
      if ($('prState')) $('prState').textContent = '(닫힘)'; return;
    }
    var n = Object.keys(b.custom || {}).filter(function (k) { return b.custom[k] && b.custom[k].use !== false && !b.custom[k].del; }).length;
    await FB.set('practice', { custom: b.custom || null, alts: b.alts || null, hide: hide, at: FB.ts() });
    if ($('prState')) $('prState').textContent = '(내 문제 ' + n + '개 열림)';
  } catch (e) { console.warn('[practice] 사본을 못 맞춤 — 규칙을 다시 게시해 주세요', e); if ($('prState')) $('prState').textContent = '⚠️ 보안 규칙을 다시 게시해 주세요'; }
}
async function setPracticeOpen(on) {
  if (on === false && !await AK.confirm('학생 혼자 연습에서 내가 올린 문제를 닫을까요?\n(기본 문제 257개는 계속 나와요)')) { $('prOpen').checked = true; return; }
  try { await FB.set('bank/practiceOff', on ? null : true); await reloadBank(); toast(on ? '혼자 연습에 내 문제도 열었어요.' : '혼자 연습에서 내 문제를 닫았어요.'); } catch (e) { err(e); }
}

/* ════════════ 🙈 학생 혼자 연습·⚔️ 대결에서 숨길 과목·단원 (2026-12-18) ════════════
 * bank/practiceHide = 숨긴 칸을 줄마다 하나씩 적은 글('과목 · 분류' = 과목 전체, '과목 · 분류|소단원' = 그 단원만).
 *   글 한 덩이로 두는 까닭: 과목·단원 이름에 Firebase 키로 못 쓰는 글자('.' 등)가 들어갈 수 있어서.
 * 저장하면 reloadBank → syncPractice 가 practice/hide 로 학생 쪽에 보낸다. 반 전체 골든벨 출제(대기실 범위)는 건드리지 않는다.
 * 과목 전체를 숨기면 나중에 그 과목에 새로 생긴 단원도 함께 숨는다. */
var Hd = { set: {}, open: {}, t: 0 };
var hdGk = function (q) { return q.subj + (q.cat ? ' · ' + q.cat : ''); };
function hdGroups() {
  var by = {};
  Bank.all().filter(function (q) { return q.use; }).forEach(function (q) {
    var gk = hdGk(q), g = by[gk] || (by[gk] = { name: gk, subs: {}, n: 0 });
    g.n++; (g.subs[q.sub] = g.subs[q.sub] || { key: gk + '|' + q.sub, sub: q.sub, n: 0 }).n++;
  });
  return Object.keys(by).sort(function (a, b) { return a.localeCompare(b, 'ko', { numeric: true }); }).map(function (k) {
    var g = by[k];
    return { name: g.name, n: g.n, subs: Object.keys(g.subs).sort(function (a, b) { return a.localeCompare(b, 'ko', { numeric: true }); }).map(function (x) { return g.subs[x]; }) };
  });
}
async function renderHide() {
  $('hdList').innerHTML = '<p class="muted">불러오는 중…</p>';
  var v = await FB.get('bank/practiceHide').catch(function () { return null; });
  Hd.set = {};
  String(v || '').split('\n').forEach(function (k) { if (k) Hd.set[k] = true; });
  drawHide();
}
function drawHide() {
  var G = hdGroups(), hiddenQ = 0, all = 0;
  $('hdList').innerHTML = G.map(function (g) {
    var gh = !!Hd.set[g.name], hs = g.subs.filter(function (x) { return gh || Hd.set[x.key]; }), hq = hs.reduce(function (a, x) { return a + x.n; }, 0);
    hiddenQ += hq; all += g.n;
    return '<details class="hd-grp' + (gh ? ' all' : hs.length ? ' some' : '') + '" data-g="' + esc(g.name) + '"' + (Hd.open[g.name] ? ' open' : '') + '>' +
      '<summary><label class="hd-gchk" onclick="event.stopPropagation()"><input type="checkbox" data-hg="' + esc(g.name) + '"' + (gh ? ' checked' : '') + '> 🙈 과목 전체 숨기기</label>' +
      '<b class="hd-gname">' + esc(g.name) + '</b><span class="muted hd-gcount">' +
        (gh ? '과목 전체 숨김 · ' + g.n + '문제' : hs.length ? '숨긴 단원 ' + hs.length + ' / ' + g.subs.length + ' · 학생에게 ' + (g.n - hq) + '문제' : '모두 보임 · ' + g.n + '문제') + '</span></summary>' +
      '<div class="hd-subs">' + g.subs.map(function (x) {
        return '<label class="hd-sub' + (gh || Hd.set[x.key] ? ' on' : '') + '"><input type="checkbox" data-hs="' + esc(x.key) + '"' + (gh || Hd.set[x.key] ? ' checked' : '') + (gh ? ' disabled' : '') + '> ' +
          esc(x.sub + (window.SUBNAME && SUBNAME[x.sub] ? ' ' + SUBNAME[x.sub] : '')) + ' <small class="muted">' + x.n + '문제</small></label>';
      }).join('') + '</div></details>';
  }).join('') || '<p class="muted">문제가 없어요.</p>';
  var cnt = Object.keys(Hd.set).length;
  $('hdSum').innerHTML = cnt ? '🙈 숨긴 문제 <b>' + hiddenQ + '</b>개 · 학생에게 보이는 문제 <b>' + (all - hiddenQ) + '</b>개' : '지금은 모두 보여요 · ' + all + '문제';
  $('hdClear').classList.toggle('hidden', !cnt);
  $('hdList').querySelectorAll('details.hd-grp').forEach(function (d) { d.addEventListener('toggle', function () { Hd.open[d.dataset.g] = d.open; }); });
  $('hdList').querySelectorAll('[data-hg]').forEach(function (c) {
    c.onchange = function () {
      var g = c.dataset.hg;
      if (c.checked) { Hd.set[g] = true; Object.keys(Hd.set).forEach(function (k) { if (k.indexOf(g + '|') === 0) delete Hd.set[k]; }); }   // 과목 전체면 단원 표시는 정리
      else delete Hd.set[g];
      drawHide(); saveHide();
    };
  });
  $('hdList').querySelectorAll('[data-hs]').forEach(function (c) {
    c.onchange = function () { if (c.checked) Hd.set[c.dataset.hs] = true; else delete Hd.set[c.dataset.hs]; drawHide(); saveHide(); };
  });
}
// 여러 칸을 잇달아 누를 때 한 번만 저장하도록 0.5초 모아서
function saveHide() {
  clearTimeout(Hd.t);
  Hd.t = setTimeout(async function () {
    try {
      var str = Object.keys(Hd.set).sort().join('\n');
      await FB.set('bank/practiceHide', str || null);
      await reloadBank();
      toast(str ? '🙈 학생 혼자 연습·대결에서 숨겼어요.' : '👀 모두 다시 보이게 했어요.');
    } catch (e) { err(e); }
  }, Hd.wait == null ? 500 : Hd.wait);
}
async function hideClear() {
  if (!await AK.confirm('숨긴 과목·단원을 모두 학생에게 다시 보이게 할까요?')) return;
  Hd.set = {}; drawHide(); saveHide();
}

/* ════════════ 양식 내려받기 ════════════ */
async function downloadTemplate() {
  try {
    var X = await loadXLSX();
    var wb = X.utils.book_new();
    var ws = X.utils.aoa_to_sheet([IMP_COLS]);
    ws['!cols'] = IMP_COLS.map(function (c) { return { wch: c === '문제' ? 50 : c === '해설' ? 40 : /보기/.test(c) ? 18 : 10 }; });
    X.utils.book_append_sheet(wb, ws, '문제');
    var ex = [IMP_COLS,
      ['', '수학', '', '1. 분수의 나눗셈', '① 분수÷분수', '하', '단답', '3/4 ÷ 1/4 의 값은?', '', '', '', '', '3', '3개', '3/4 안에 1/4이 3번 들어가요.', 'p.12', '', '', ''],
      ['', '과학', '생물', '2. 생물과 환경', '① 생태계', '중', 'OX', '분해자는 죽은 생물을 분해해 양분을 얻는다.', '', '', '', '', 'O', '', '곰팡이·세균 같은 분해자가 죽은 생물을 분해해요.', '', '', '', ''],
      ['', '국어', '맞춤법', '맞춤법', '헷갈리는 말', '상', '객관식', '바르게 쓴 것은?', '어의없다', '어이없다', '어이업다', '어의업다', '2', '', '"어이없다"가 맞아요.', '', '', '', ''],
      ['', '상식', '국기', '세계 여러 나라', '국기', '중', '단답', '그림의 국기는 어느 나라 국기일까요?', '', '', '', '', '대한민국', '한국, 우리나라', '', '', 'https://upload.wikimedia.org/wikipedia/commons/0/09/Flag_of_South_Korea.svg', '', '']];
    var wx = X.utils.aoa_to_sheet(ex); wx['!cols'] = ws['!cols'];
    X.utils.book_append_sheet(wb, wx, '예시');
    var guide = [
      ['도전! 골든벨 문제 양식 — 작성 안내'], [''],
      ['[문제] 시트에 한 줄에 한 문제씩 써요. 머리글(첫 줄)은 지우지 마세요. [예시] 시트를 참고하세요.'], [''],
      ['열', '꼭?', '쓰는 법'],
      ['ID', '', '비워 두면 자동으로 만들어져요. 이미 있는 문제의 ID를 쓰면 그 문제를 고쳐요(내보내기 → 고쳐서 다시 올리기).'],
      ['과목', '꼭', '예: 사회, 수학, 과학, 국어, 영어, 상식 … 진행 화면에서 과목별로 골라 낼 수 있어요.'],
      ['분류', '', '과목 안의 묶음 (예: 역사퀴즈, 생물, 맞춤법). 비워도 돼요.'],
      ['단원', '', '범위 고르기의 큰 칸 (예: 1. 분수의 나눗셈). 비우면 "전체".'],
      ['차시', '', '범위 고르기의 작은 칸 (예: ① 분수÷분수). 같은 차시는 글자를 똑같이 써야 한 칸에 모여요. 비우면 "전체".'],
      ['난이도', '', '하 / 중 / 상 (쉬움·보통·어려움, 1·2·3도 돼요). 비우면 중. 점수: 하 1, 중 2, 상 3'],
      ['유형', '', '단답 / OX / 객관식. 비우면 정답과 보기를 보고 알아서 정해요.'],
      ['문제', '꼭', '문제 글'],
      ['보기1~4', '객관식만', '2~4개'],
      ['정답', '꼭', '단답: 정답 글자 / OX: O 또는 X / 객관식: 번호(1~4, ③, 3번 모두 돼요) 또는 정답 보기 글자 그대로'],
      ['인정답안', '', '단답에서 함께 맞게 처리할 말 (쉼표로 구분). 띄어쓰기·문장부호는 원래 무시해요.'],
      ['해설', '', '정답 공개 때 함께 보여요'],
      ['쪽', '', '교과서·자료 쪽수 (예: p.12)'],
      ['그림', '', '그림 주소(https://로 시작). 문제와 함께 큰 화면과 학생 화면에 보여요.'],
      ['사용', '', 'N이면 지우지 않고 출제에서만 빼요. 비우면 사용.'],
      ['배움주제', '', '메모용 (비워도 돼요)'], [''],
      ['팁', '', 'Claude에게 "골든벨 양식으로 ○○ 문제 20개 만들어 줘"라고 하면 이 양식의 엑셀 파일로 받아서 바로 올릴 수 있어요.'],
      ['팁', '', '구글 시트에서 쓴 경우: 머리글까지 드래그해 복사 → 올리기 칸에 붙여 넣기 해도 돼요.']];
    var wg = X.utils.aoa_to_sheet(guide); wg['!cols'] = [{ wch: 10 }, { wch: 8 }, { wch: 110 }];
    X.utils.book_append_sheet(wb, wg, '작성 안내');
    X.writeFile(wb, '골든벨_문제양식.xlsx');
  } catch (e) { toast('⚠️ ' + e.message, 5000); }
}

/* ════════════ 올리기: 파일·붙여넣기 → 표(2차원 배열) ════════════ */
async function impFile(input) {
  var f = input.files && input.files[0]; input.value = '';
  if (!f) return;
  $('impMsg').textContent = '읽는 중… (' + f.name + ')';
  try {
    var aoa;
    if (/\.(tsv|txt)$/i.test(f.name)) aoa = parseTSV(await f.text());
    else {
      var X = await loadXLSX();
      var wb = X.read(await f.arrayBuffer(), { type: 'array' });
      aoa = pickSheet(X, wb);
    }
    impRows(aoa, f.name);
  } catch (e) { $('impMsg').textContent = '⚠️ 파일을 읽지 못했어요: ' + e.message; }
}
function impPaste() {
  var t = $('impText').value;
  if (!t.trim()) { toast('시트에서 머리글까지 복사해서 붙여 넣어 주세요.'); return; }
  impRows(parseTSV(t), '붙여 넣은 내용');
}
/** '문제' 시트 → 없으면 머리글에 문제·정답이 있는 첫 시트 (예시·작성 안내는 건너뜀) */
function pickSheet(X, wb) {
  var names = wb.SheetNames.slice();
  var order = names.filter(function (n) { return n === '문제'; }).concat(names.filter(function (n) { return n !== '문제' && n !== '작성 안내' && n !== '예시'; }));
  for (var i = 0; i < order.length; i++) {
    var aoa = X.utils.sheet_to_json(wb.Sheets[order[i]], { header: 1, defval: '', raw: false });
    var h = findHeader(aoa);
    if (h >= 0 && aoa.length > h + 1) return aoa;
  }
  if (names.indexOf('예시') >= 0) throw new Error('[문제] 시트가 비어 있어요. 문제를 써서 다시 올려 주세요. ([예시] 시트는 올리지 않아요)');
  throw new Error('"문제"와 "정답" 머리글이 있는 시트를 찾지 못했어요.');
}
/** 따옴표로 감싼 칸(칸 안 줄바꿈)까지 처리하는 간단한 TSV 읽기 (구글 시트·엑셀 복사 모양) */
function parseTSV(t) {
  t = String(t).replace(/\r\n?/g, '\n');
  var rows = [], row = [], cell = '', q = false;
  for (var i = 0; i < t.length; i++) {
    var c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
function hkey(s) { return String(s || '').replace(/\(.*?\)|\[.*?\]/g, '').replace(/[\s_·.:]/g, '').toLowerCase(); }
function findHeader(aoa) {
  for (var i = 0; i < Math.min(aoa.length, 6); i++) {
    var ks = aoa[i].map(hkey);
    if (ks.indexOf('문제') >= 0 && (ks.indexOf('정답') >= 0 || ks.indexOf('답') >= 0)) return i;
  }
  return -1;
}

/* ════════════ 한 줄 다듬기·검사 ════════════ */
var DIFF_ALIAS = { 하: '하', 쉬움: '하', 쉬운: '하', 쉽다: '하', easy: '하', 1: '하', 중: '중', 보통: '중', normal: '중', 2: '중', 상: '상', 어려움: '상', 어려운: '상', 어렵다: '상', hard: '상', 3: '상' };
var TYPE_ALIAS = { 단답: '단답', 단답형: '단답', 주관식: '단답', 서술: '단답', ox: 'OX', 'o/x': 'OX', ox퀴즈: 'OX', 참거짓: 'OX', 객관식: '객관식', 선다형: '객관식', 사지선다: '객관식', '4지선다': '객관식', 선택형: '객관식' };
function oxOf(a) {
  var s = String(a).trim().toLowerCase();
  if (['o', '○', '⭕', 'ㅇ', '맞다', '맞음', '참', 'true', 'yes'].indexOf(s) >= 0) return 'O';
  if (['x', '×', '❌', 'ㅌ', '틀리다', '틀림', '거짓', 'false', 'no'].indexOf(s) >= 0) return 'X';
  return '';
}
/** 객관식 정답 → '1'~'4' (번호·동그라미 숫자·'3번'·보기 글자 모두 받음) */
function mcOf(a, ch) {
  var s = String(a).trim();
  var k = '①②③④'.indexOf(s.charAt(0)); if (k >= 0) return String(k + 1);
  var m = s.match(/^([1-4])\s*번?$/); if (m) return m[1];
  var n = Bank.norm(s);
  for (var i = 0; i < 4; i++) if (ch[i] && Bank.norm(ch[i]) === n) return String(i + 1);
  return '';
}
function cleanRow(raw) {
  var g = function (k) { return String(raw[k] == null ? '' : raw[k]).trim(); };
  var q = { id: g('id'), subj: g('subj'), cat: g('cat'), sub: g('sub') || '전체', les: g('les') || '전체', topic: g('topic'),
    q: g('q'), ch: [g('c1'), g('c2'), g('c3'), g('c4')], a: g('a'), alts: g('alts'), exp: g('exp'), page: g('page'), img: '', use: true };
  var errs = [], warns = [];
  var d = g('diff').toLowerCase(); q.diff = DIFF_ALIAS[d] || '';
  if (!q.diff) { q.diff = '중'; if (d) warns.push('난이도 "' + d + '"→중'); }
  var t = TYPE_ALIAS[g('type').toLowerCase().replace(/\s/g, '')] || '';
  if (!t) {   // 유형을 비웠으면 정답·보기로 짐작
    if (q.ch.filter(Boolean).length >= 2 && mcOf(q.a, q.ch)) t = '객관식';
    else if (oxOf(q.a)) t = 'OX';
    else t = '단답';
    if (g('type')) warns.push('유형 "' + g('type') + '"→' + t);
  }
  q.type = t;
  if (t === 'OX') { var o = oxOf(q.a); if (o) q.a = o; else errs.push('OX 정답은 O나 X'); }
  if (t === '객관식') {
    if (q.ch.filter(Boolean).length < 2) errs.push('보기가 2개 이상 필요');
    var mc = mcOf(q.a, q.ch);
    if (!mc) errs.push('정답 번호(1~4)를 알 수 없음');
    else if (!q.ch[+mc - 1]) errs.push(mc + '번 보기가 비어 있음');
    else q.a = mc;
  } else q.ch = ['', '', '', ''];
  if (t !== '단답') q.alts = '';
  if (!q.subj) errs.push('과목 없음');
  if (!q.q) errs.push('문제 없음');
  if (!q.a) errs.push('정답 없음');
  if (g('img')) { q.img = Bank.safeImg(g('img')); if (!q.img) warns.push('그림 주소가 https://로 시작하지 않아 뺐어요'); }
  var u = g('use').toLowerCase(); if (['n', 'no', '아니오', '아니요', 'x', '숨김', '안함', 'false'].indexOf(u) >= 0) q.use = false;
  if (q.q.length > 300) warns.push('문제가 길어요(' + q.q.length + '자)');
  return { q: q, errs: errs, warns: warns };
}

/* ════════════ 미리보기 ════════════ */
function impRows(aoa, from) {
  var h = findHeader(aoa);
  if (h < 0) { $('impMsg').textContent = '⚠️ 첫 줄(머리글)에 "문제"와 "정답" 칸이 있어야 해요. 양식을 내려받아 써 주세요.'; Imp.rows = []; $('impPrev').innerHTML = ''; return; }
  var head = aoa[h].map(hkey), col = {};
  Object.keys(IMP_ALIAS).forEach(function (f) {
    var i = head.findIndex(function (x) { return IMP_ALIAS[f].indexOf(x) >= 0; });
    if (i >= 0) col[f] = i;
  });
  // 지금 문제은행: 같은 과목·같은 문제 글이면 중복으로 본다
  var seen = {}; Bank.all().forEach(function (b) { seen[b.subj + '|' + Bank.norm(b.q)] = b.id; });
  var taken = {}, out = [];
  aoa.slice(h + 1).forEach(function (r, i) {
    if (!r.some(function (c) { return String(c).trim(); })) return;          // 빈 줄
    var raw = {}; Object.keys(col).forEach(function (f) { raw[f] = r[col[f]]; });
    var c = cleanRow(raw), q = c.q, st;
    var dupKey = q.subj + '|' + Bank.norm(q.q);
    if (c.errs.length) st = 'err';
    else if (q.id) {
      q.id = q.id.replace(/[.#$\[\]\/]/g, '_');
      st = Bank.get(q.id) || Bank.isFileId(q.id) ? 'upd' : 'new';
      if (taken[q.id]) { st = 'err'; c.errs.push('같은 ID가 두 번 있음'); }
    } else if (seen[dupKey]) { st = 'dup'; c.warns.push('이미 있는 문제 (' + seen[dupKey] + ')'); }
    else st = 'new';
    if (st === 'new' || st === 'upd') {
      if (!q.id) q.id = Bank.nextId(q.sub, q.subj, taken);
      taken[q.id] = 1; seen[dupKey] = q.id;
    }
    out.push({ line: h + i + 2, q: q, st: st, errs: c.errs, warns: c.warns });
  });
  Imp.rows = out;
  var n = { new: 0, upd: 0, dup: 0, err: 0 }; out.forEach(function (x) { n[x.st]++; });
  var missing = ['subj', 'q', 'a'].filter(function (f) { return col[f] == null; }).map(function (f) { return { subj: '과목', q: '문제', a: '정답' }[f]; });
  $('impMsg').innerHTML = esc(from) + ' — ' + out.length + '줄: <b class="okc">새 문제 ' + n.new + '</b> · <b class="updc">고침 ' + n.upd + '</b> · <span class="muted">중복 건너뜀 ' + n.dup + '</span> · <b class="errc">오류 ' + n.err + '</b>' +
    (missing.length ? '<br>⚠️ 머리글에 ' + missing.join(', ') + ' 칸이 없어요.' : '');
  var label = { new: '새 문제', upd: '고침', dup: '중복', err: '오류' };
  $('impPrev').innerHTML = out.length ? '<table class="restbl imptbl"><tr><th>줄</th><th>상태</th><th>과목</th><th>단원·차시</th><th>난이도</th><th>유형</th><th>문제</th><th>정답</th></tr>' +
    out.slice(0, 300).map(function (x) {
      var q = x.q, note = x.errs.concat(x.warns).join(' · ');
      return '<tr class="st-' + x.st + '"><td>' + x.line + '</td><td><b>' + label[x.st] + '</b>' + (note ? '<div class="note">' + esc(note) + '</div>' : '') + '</td><td>' + esc(q.subj + (q.cat ? '·' + q.cat : '')) + '</td><td>' + esc(q.sub + ' ' + q.les) + '</td><td>' + esc(q.diff) + '</td><td>' + esc(q.type) + '</td><td>' + esc(q.q.slice(0, 60)) + (q.img ? ' 🖼' : '') + '</td><td>' + esc(q.type === '객관식' && q.a ? '①②③④'[+q.a - 1] + ' ' + (q.ch[+q.a - 1] || '') : q.a) + '</td></tr>';
    }).join('') + '</table>' + (out.length > 300 ? '<p class="muted">앞 300줄만 보여요 (저장은 전부 돼요).</p>' : '') : '';
  $('impSave').disabled = !(n.new + n.upd);
  $('impSave').textContent = '✅ ' + (n.new + n.upd) + '문제 저장하기';
}
async function impSave() {
  var ok = Imp.rows.filter(function (x) { return x.st === 'new' || x.st === 'upd'; });
  if (!ok.length) return;
  var up = {}, now = FB.ts();
  ok.forEach(function (x) {
    var q = x.q, key = q.id.replace(/[.#$\[\]\/]/g, '_');
    up[key] = { id: q.id, subj: q.subj, cat: q.cat, sub: q.sub, les: q.les, topic: q.topic, diff: q.diff, type: q.type, q: q.q,
      ch: q.ch, a: q.a, alts: q.alts, exp: q.exp, page: q.page, img: q.img, use: q.use, at: now };
  });
  $('impSave').disabled = true; $('impSave').textContent = '저장하는 중…';
  try {
    await FB.update('bank/custom', up);
    var r = await reloadBank();
    toast('🎉 ' + ok.length + '문제를 저장했어요! (문제은행 전체 ' + r.total + '개)', 5000);
    Imp.rows = []; $('impPrev').innerHTML = ''; $('impText').value = '';
    $('impMsg').textContent = '저장했어요. [📋 문제 목록]에서 확인할 수 있어요.';
    $('impSave').textContent = '✅ 저장하기';
  } catch (e) { err(e); $('impSave').disabled = false; $('impSave').textContent = '✅ 다시 저장하기'; }
}

/* ════════════ 문제 목록 ════════════ */
// 지우기: 올린 문제는 Firebase에서 바로 지우고, 기본 문제(저장소)는 bank/custom/{ID} 에 {del:true} 표시를 남겨 빼 둔다.
// 표시만 지우면 기본 문제가 되살아난다 → [지운 기본 문제] 칸에서 [되살리기].
function renderBankList() {
  var all = Bank.all(), gone = Bank.gone();
  var subjs = Array.from(new Set(all.map(function (q) { return q.subj; }))).sort(function (a, b) { return a.localeCompare(b, 'ko'); });
  var sel = $('blSubj'), cur = sel.value;
  sel.innerHTML = '<option value="">전체 과목 (' + all.length + ')</option>' + subjs.map(function (s) {
    var n = all.filter(function (q) { return q.subj === s; }).length;
    return '<option value="' + esc(s) + '"' + (s === cur ? ' selected' : '') + '>' + esc(s) + ' (' + n + ')</option>';
  }).join('');
  var f = sel.value, kw = Bank.norm($('blFind').value), hid = $('blHidden').checked, showGone = $('blGone') && $('blGone').checked;
  var match = function (q) {
    if (f && q.subj !== f) return false;
    if (kw && Bank.norm(q.q + ' ' + q.a + ' ' + q.sub + ' ' + q.les + ' ' + q.cat).indexOf(kw) < 0) return false;
    return true;
  };
  var list = showGone ? gone.filter(match) : all.filter(function (q) { return match(q) && !(hid && q.use); });
  if ($('blGoneN')) $('blGoneN').textContent = gone.length ? '(' + gone.length + ')' : '';
  $('blCount').textContent = list.length + '문제' + (list.length > 300 ? ' (앞 300개만 보여요)' : '');
  $('blDelSubj').classList.toggle('hidden', !f || showGone || !all.some(function (q) { return q.subj === f; }));
  $('blBody').innerHTML = list.slice(0, 300).map(function (q) {
    var badge = showGone ? '<span class="src over">지움</span>' : q.src === 'file' ? '<span class="src file">기본</span>' : q.over ? '<span class="src over">고침</span>' : '<span class="src cus">추가</span>';
    var ans = q.type === '객관식' ? MARKS[+q.a - 1] + ' ' + (q.ch[+q.a - 1] || '') : q.a;
    var id = esc(q.id);
    var btns = showGone
      ? '<button class="btn ghost" onclick="blRestore(\'' + id + '\')">되살리기</button>'
      : '<button class="btn ghost" onclick="blToggle(\'' + id + '\')">' + (q.use ? '숨기기' : '보이기') + '</button>' +
        (q.over ? '<button class="btn ghost" onclick="blDelete(\'' + id + '\',1)">원래대로</button>' : '') +
        '<button class="btn ghost" style="color:var(--bad)" onclick="blDelete(\'' + id + '\')">지우기</button>';
    return '<tr class="' + (q.use || showGone ? '' : 'hid') + '"><td>' + badge + '</td><td>' + esc(q.subj + (q.cat ? '·' + q.cat : '')) + '<div class="note">' + esc(q.sub + ' ' + q.les) + '</div></td>' +
      '<td><span class="diff d' + q.diff + '">' + q.diff + '</span></td><td>' + esc(q.type) + '</td><td>' + esc(q.q) + (q.img ? ' 🖼' : '') + '<div class="note">정답: ' + esc(ans) + ' · ' + esc(q.id) + '</div></td>' +
      '<td class="btns">' + btns + '</td></tr>';
  }).join('') || '<tr><td colspan="6" class="muted">' + (showGone ? '지운 기본 문제가 없어요.' : '조건에 맞는 문제가 없어요.') + '</td></tr>';
}
function customPayload(q) {
  return { id: q.id, subj: q.subj, cat: q.cat, sub: q.sub, les: q.les, topic: q.topic || '', diff: q.diff, type: q.type, q: q.q,
    ch: q.ch, a: q.a, alts: (q.alts || []).join(', '), exp: q.exp || '', page: q.page || '', img: q.img || '', use: q.use, at: FB.ts() };
}
function safeKey(id) { return String(id).replace(/[.#$\[\]\/]/g, '_'); }
/** 지우는 방법 한 개: 기본 문제(또는 기본 문제를 고친 것)는 지움 표시, 올린 문제는 그냥 지움 */
function delOp(q) {
  if (q.src === 'file' || q.over) return { path: q.src === 'custom' ? q.key : safeKey(q.id), val: { id: q.id, del: true, at: FB.ts() } };
  return { path: q.key, val: null };
}
async function blToggle(id) {
  var q = Bank.get(id); if (!q) return;
  try {
    if (q.src === 'custom') await FB.set('bank/custom/' + q.key + '/use', !q.use);
    else { var p = customPayload(q); p.use = !q.use; await FB.set('bank/custom/' + safeKey(id), p); }   // 기본 문제는 덮어쓰는 사본으로 숨긴다
    await reloadBank(); renderBankList();
  } catch (e) { err(e); }
}
/** back=1 이면 '원래대로'(고친 내용만 지움), 아니면 문제를 지운다 */
async function blDelete(id, back) {
  var q = Bank.get(id); if (!q) return;
  if (back) {
    if (!q.over || !await AK.confirm('고친 내용을 지우고 원래 기본 문제로 되돌릴까요?')) return;
    try { await FB.remove('bank/custom/' + q.key); await reloadBank(); renderBankList(); toast('원래대로 되돌렸어요.'); } catch (e) { err(e); }
    return;
  }
  var base = q.src === 'file' || q.over;
  if (!await AK.confirm('이 문제를 지울까요?\n\n' + q.q + (base ? '\n\n(기본 문제라서 [지운 기본 문제]에서 되살릴 수 있어요)' : ''))) return;
  var op = delOp(q);
  try {
    if (op.val) await FB.set('bank/custom/' + op.path, op.val); else await FB.remove('bank/custom/' + op.path);
    await reloadBank(); renderBankList(); toast('지웠어요.');
  } catch (e) { err(e); }
}
async function blRestore(id) {
  var q = Bank.gone().find(function (x) { return x.id === id; }); if (!q) return;
  try { await FB.remove('bank/custom/' + q.key); await reloadBank(); renderBankList(); toast('되살렸어요.'); } catch (e) { err(e); }
}
async function blDeleteSubj() {
  var f = $('blSubj').value; if (!f) return;
  var ks = Bank.all().filter(function (q) { return q.subj === f; });
  var nBase = ks.filter(function (q) { return q.src === 'file' || q.over; }).length;
  if (!ks.length) return;
  if (!await AK.confirm('[' + f + '] 과목 문제 ' + ks.length + '개를 모두 지울까요?' +
    (nBase ? '\n\n기본 문제 ' + nBase + '개는 [지운 기본 문제]에서 되살릴 수 있어요.' : '') +
    (ks.length - nBase ? '\n올린 문제 ' + (ks.length - nBase) + '개는 되살릴 수 없어요(엑셀로 다시 올리면 돼요).' : ''))) return;
  var up = {}; ks.forEach(function (q) { var op = delOp(q); up[op.path] = op.val; });
  try { await FB.update('bank/custom', up); await reloadBank(); renderBankList(); toast(ks.length + '문제를 지웠어요.'); } catch (e) { err(e); }
}

/* ════════════ 엑셀로 내보내기 (고쳐서 다시 올리면 같은 ID로 고쳐진다) ════════════ */
async function exportBank() {
  try {
    var X = await loadXLSX(), f = $('blSubj').value;
    var list = Bank.all().filter(function (q) { return !f || q.subj === f; });
    var aoa = [IMP_COLS].concat(list.map(function (q) {
      return [q.id, q.subj, q.cat, q.sub, q.les, q.diff, q.type, q.q, q.ch[0], q.ch[1], q.ch[2], q.ch[3], q.a, (q.alts || []).join(', '), q.exp, q.page, q.img || '', q.use ? '' : 'N', q.topic || ''];
    }));
    var wb = X.utils.book_new(), ws = X.utils.aoa_to_sheet(aoa);
    ws['!cols'] = IMP_COLS.map(function (c) { return { wch: c === '문제' ? 50 : c === '해설' ? 40 : /보기/.test(c) ? 18 : 10 }; });
    X.utils.book_append_sheet(wb, ws, '문제');
    X.writeFile(wb, '골든벨_문제은행' + (f ? '_' + f : '') + '.xlsx');
  } catch (e) { toast('⚠️ ' + e.message, 5000); }
}
