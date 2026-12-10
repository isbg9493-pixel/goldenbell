/**
 * 도전! 골든벨 — 학생 화면 (아이패드)
 *
 * 원본은 1.5초마다 서버에 물어봤지만(studentPoll), 여기서는 Firebase가 바뀌면 바로 그린다.
 * 학생이 쓰는 곳은 딱 네 군데 (보안 규칙이 지킨다)
 *   rooms/{방}/roster/{내 uid}          입장 (이름)
 *   rooms/{방}/answers/{문항}/{내 uid}  답 (문제 시간 안에만)
 *   rooms/{방}/pick/{내 uid}            팀 고르기 (선생님이 켰을 때만)
 *   rooms/{방}/tname/{팀}               팀 이름 (그 팀 리더만)
 *   rooms/{방}/claim/{체크보드번호}     학급 명단 입장일 때 내 이름 잡기 (한 이름에 한 기기, 💰 MKL 용)
 * 기기마다 익명 번호(uid)가 있어서, 새로고침해도 같은 학생으로 이어진다.
 */
'use strict';
var code = '', uid = '', R = null, M = null, V = null, offs = [], lastKey = '', joined = false;
var sending = false, cdShown = -1, lastTick = -1, seenRevive = 0, wasAlive = true, raf = 0, seenTeamFx = 0, curAns = '';

function qs(k) { return new URLSearchParams(location.search).get(k); }
function rp(sub) { return 'rooms/' + code + (sub ? '/' + sub : ''); }
function msgOf(e) { var m = String((e && (e.code || e.message)) || e); return /permission/i.test(m) ? '지금은 할 수 없어요.' : m; }

$('joinBell').innerHTML = bellSVG(120);
/* ── 캐릭터 고르기 (남학생/여학생 모습). 이 기기에 기억해 두고, 대기실에서 바꿀 수 있다 ── */
var myG = store('gb_g');
function renderGpick() {
  $('gpick').innerHTML = [['m', '남학생'], ['f', '여학생']].map(function (x) {
    return '<button type="button" class="gbtn' + (myG === x[0] ? ' on' : '') + '" onclick="pickG(\'' + x[0] + '\')">' +
      AV.svg({ g: x[0], pose: 'show', face: myG === x[0] ? 'happy' : 'smile', board: { kind: 'text', text: x[1] } }) + '</button>';
  }).join('');
}
function pickG(g) { myG = g; store('gb_g', g); SFX.unlock(); SFX.submit(); renderGpick(); if ($('joinErr').textContent.indexOf('캐릭터') >= 0) $('joinErr').textContent = ''; }
renderGpick();
async function changeG() {
  var g = V && V.me.g === 'f' ? 'm' : 'f';
  try { await FB.set(rp('roster/' + uid + '/g'), g); myG = g; store('gb_g', g); SFX.revive(); lastKey = ''; } catch (e) { toast('지금은 바꿀 수 없어요.'); }
}
$('room').value = qs('r') || store('gb_lastroom') || '';
$('name').value = store('gb_name') || '';

/* ── 💰 학급 명단 입장: 선생님이 켜면(rooms/{방}/cls) 이름을 쓰는 대신 우리반 명단에서 내 이름을 누른다 ── */
var CLS = null, CLAIM = {}, selHs = '';
async function loadCls() {
  var c = $('room').value.replace(/[^0-9]/g, '');
  if (c.length !== 4) { CLS = null; drawCls(); return; }
  try {
    await fbReady; uid = FB.uid;
    var cls = await FB.get('rooms/' + c + '/cls');
    CLS = cls && Object.keys(cls).length ? cls : null;
    CLAIM = CLS ? ((await FB.get('rooms/' + c + '/claim')) || {}) : {};
    if (CLS && !selHs) selHs = Object.keys(CLAIM).find(function (h) { return CLAIM[h] === uid; }) || '';
  } catch (e) { CLS = null; }
  drawCls();
}
function clsButtons(onPick) {
  return Object.keys(CLS).sort(function (a, b) { return (CLS[a].no || 0) - (CLS[b].no || 0); }).map(function (h) {
    var other = CLAIM[h] && CLAIM[h] !== uid;
    return '<button type="button" class="cbtn' + (h === selHs ? ' on' : '') + '"' + (other ? ' disabled' : '') + ' onclick="' + onPick + '(\'' + h + '\')"><small>' + (CLS[h].no || '') + '</small>' + esc(CLS[h].n) + '</button>';
  }).join('');
}
function drawCls() {
  var box = $('clsPick'); if (!box) return;
  $('name').classList.toggle('hidden', !!CLS);
  box.classList.toggle('hidden', !CLS);
  if (CLS) box.innerHTML = '<div class="muted">우리반 명단에서 내 이름을 눌러 주세요</div><div class="cgrid">' + clsButtons('pickHs') + '</div>';
}
function pickHs(h) { selHs = h; SFX.submit(); drawCls(); if ($('joinErr').textContent.indexOf('이름') >= 0) $('joinErr').textContent = ''; }
$('room').addEventListener('input', function () { if ($('room').value.replace(/[^0-9]/g, '').length === 4) loadCls(); else { CLS = null; drawCls(); } });
if ($('room').value.length === 4) loadCls();
/* 이름을 직접 쓰고 들어왔는데 선생님이 학급 명단을 켠 경우: 대기실에서 내 이름을 한 번 고른다 */
function renderLinkPick() {
  CLS = R.cls; CLAIM = R.claim || {};
  $('main').innerHTML = '<div class="scr fadein" style="min-height:70vh"><h2 style="margin:0">💰 우리반 명단에서 내 이름을 눌러 주세요</h2><p class="muted">그래야 골든벨이 끝나고 MKL을 받을 수 있어요</p><div class="cgrid">' + clsButtons('linkHs') + '</div><div class="err" id="lkErr"></div></div>';
}
async function linkHs(h) {
  try {
    var up = {}; up['claim/' + h] = uid; up['roster/' + uid + '/hs'] = h; up['roster/' + uid + '/n'] = String(R.cls[h].n).slice(0, 16);
    await FB.update(rp(), up); selHs = h; lastKey = ''; SFX.submit();
    $('tMe').textContent = R.cls[h].n;
  } catch (e) { if ($('lkErr')) $('lkErr').textContent = '그 이름은 이미 다른 기기가 골랐어요. 선생님께 말씀드려 주세요.'; }
}

async function join() {
  SFX.unlock();
  var c = $('room').value.replace(/[^0-9]/g, ''), n = $('name').value.trim().replace(/\s+/g, ' ');
  if (c.length !== 4) { $('joinErr').textContent = '방 코드 4자리를 확인해 주세요.'; return; }
  if (CLS) { if (!selHs || !CLS[selHs]) { $('joinErr').textContent = '명단에서 내 이름을 눌러 주세요.'; return; } n = String(CLS[selHs].n); }
  if (!n) { $('joinErr').textContent = '이름을 써 주세요.'; return; }
  if (n.length > 12) { $('joinErr').textContent = '이름은 12자까지예요.'; return; }
  if (!myG) { $('joinErr').textContent = '내 캐릭터를 골라 주세요.'; return; }
  $('joinErr').textContent = '입장하는 중…';
  try {
    await fbReady; uid = FB.uid;
    var meta = await FB.get('roomMeta/' + c);
    if (!meta) { $('joinErr').textContent = '그런 방이 없어요. 방 코드를 확인해 주세요.'; return; }
    var room = (await FB.get('rooms/' + c)) || {};
    if (room.kicked && room.kicked[uid]) { $('joinErr').textContent = '선생님이 방에서 내보냈어요. 선생님께 말씀드려 주세요.'; return; }
    var roster = room.roster || {}, mine = roster[uid];
    // 같은 이름이 이미 있으면 (2), (3)…을 붙인다
    var name = n, k = 2, taken = function (x) { return Object.keys(roster).some(function (u) { return u !== uid && roster[u].n === x; }); };
    var cls = room.cls && Object.keys(room.cls).length ? room.cls : null;
    if (cls && CLS && selHs) {
      // 학급 명단 입장: 이름 잡기 + 입장을 한 번에 (규칙: 그 이름을 다른 기기가 잡지 않았을 때만)
      var up = {}; up['claim/' + selHs] = uid; up['roster/' + uid] = { n: name, j: mine ? mine.j : FB.ts(), g: myG, hs: selHs };
      try { await FB.update('rooms/' + c, up); } catch (e2) { await loadCls(); $('joinErr').textContent = '그 이름은 이미 다른 기기가 골랐어요. 선생님께 말씀드려 주세요.'; return; }
    } else if (cls) { CLS = null; await loadCls(); $('joinErr').textContent = '선생님이 학급 명단 입장을 켰어요. 내 이름을 눌러 주세요.'; return; }
    else {
      while (taken(name)) name = n + '(' + (k++) + ')';
      if (!mine || mine.n !== name || mine.g !== myG) await FB.set('rooms/' + c + '/roster/' + uid, { n: name, j: mine ? mine.j : FB.ts(), g: myG });
    }
    code = c; joined = true;
    if (!CLS) store('gb_name', n); store('gb_lastroom', c);
    $('tRoom').textContent = meta.name; $('tMe').textContent = name;
    $('scrJoin').classList.add('hidden'); $('scrGame').classList.remove('hidden');
    $('joinErr').textContent = '';
    SFX.submit();
    subscribe();
  } catch (e) { $('joinErr').textContent = msgOf(e); }
}

function subscribe() {
  offs.forEach(function (f) { f(); }); offs = [];
  offs.push(FB.on('roomMeta/' + code, function (m) { M = m; if (!m) { stopAll(); showMsg('방이 닫혔어요', '선생님이 방을 다시 열면 새로고침 해 주세요.'); } else if (R) onData(); }));
  offs.push(FB.on(rp(), function (r) { R = r || {}; if (M) onData(); }));
  if (!raf) raf = requestAnimationFrame(frame);
}
function stopAll() { offs.forEach(function (f) { f(); }); offs = []; joined = false; }
function showMsg(t, s) { lastKey = 'msg'; $('main').innerHTML = '<div class="scr" style="min-height:70vh"><h2>' + esc(t) + '</h2><p class="muted">' + esc(s) + '</p><button class="btn" onclick="location.reload()">새로고침</button></div>'; }

function onData() {
  var roster = R.roster || {};
  if (!roster[uid]) {
    if (R.kicked && R.kicked[uid]) { stopAll(); showMsg('방에서 나왔어요', '선생님이 내보냈어요. 다시 들어오려면 선생님께 말씀드려 주세요.'); return; }
    return;   // 방금 입장해서 아직 반영 전
  }
  if (R.cls && !roster[uid].hs && (!R.live || R.live.status === 'lobby')) { lastKey = 'link'; renderLinkPick(); return; }
  V = makeV();
  render();
}

/** Firebase 데이터 → 원본 GAS의 V와 같은 모양 */
function makeV() {
  var L = R.live || { status: 'lobby' }, roster = R.roster || {}, stats = R.stats || {};
  var s = stats[uid] || {};
  var me = { n: roster[uid].n, g: roster[uid].g === 'f' ? 'f' : 'm', alive: s.alive !== false, out: s.out || 0, ok: s.ok || 0, sc: s.sc || 0, pl: s.pl || 0, t: s.t || '' };
  var mode = L.phase === 'placement' ? 'score' : ((L.cfg || {}).mode || 'survival');
  var teamsObj = L.teams || {}, team = null, teams = null;
  if (L.teamMode) {
    teams = Object.keys(teamsObj).map(function (id) {
      var t = teamsObj[id], n = Object.keys(roster).filter(function (u) { return stats[u] && stats[u].t === id; }).length;
      return { id: id, name: t.name, color: t.color, o: t.o || 0, n: n };
    }).sort(function (a, b) { return a.o - b.o; });
    var myT = teamsObj[me.t];
    if (myT) {
      var mem = Object.keys(roster).filter(function (u) { return stats[u] && stats[u].t === me.t; }).sort(function (a, b) { return (roster[a].j || 0) - (roster[b].j || 0); });
      team = { id: me.t, name: myT.name, color: myT.color, named: !!myT.named, leader: myT.leader === uid,
        leaderName: roster[myT.leader] ? roster[myT.leader].n : '', members: mem.map(function (u) { return roster[u].n; }) };
    }
  }
  var rv = L.rv ? Object.assign({}, L.rv) : null;
  if (rv) {
    var r = (rv.res || {})[uid];
    rv.mine = r ? { ok: !!r[0], ans: r[1] || '', counted: !!r[2] } : { ok: false, ans: '', counted: false };
    rv.alts = arr(rv.alts);
  }
  var list = Object.keys(roster).map(function (u) { var x = stats[u] || {}; return { pid: u, n: roster[u].n, alive: x.alive !== false, ok: x.ok || 0, sc: x.sc || 0 }; });
  list.sort(function (a, b) { return mode === 'survival' ? ((b.alive ? 1 : 0) - (a.alive ? 1 : 0) || b.ok - a.ok) : (b.sc - a.sc || b.ok - a.ok); });
  var myRank = 1 + list.filter(function (p) { return p.sc > me.sc; }).length;
  var ans = (R.answers && L.idx != null && R.answers[L.idx] && R.answers[L.idx][uid]) || null;
  var standings = L.teamMode ? (L.status === 'final' ? arr(L.standings) : (rv && rv.teams ? arr(rv.teams) : null)) : null;
  return {
    status: L.status || 'lobby', phase: L.phase || 'main', gameNo: L.gameNo || 0, total: L.total || 0, qp: L.qp || null,
    startAt: L.startAt || 0, deadline: L.deadline || 0, mode: mode, rv: rv, teamMode: !!L.teamMode, teamJoin: !!L.teamJoin,
    teams: teams, team: team, me: me, count: Object.keys(roster).length, myAns: ans ? ans.a : '',
    alive: list.filter(function (p) { return p.alive; }).length, standings: standings && standings.length ? standings : null,
    rank: list.slice(0, 10), myRank: myRank, reviveFx: L.reviveFx || 0, teamFx: L.teamFx || 0, idx: L.idx
  };
}

function render() {
  var me = V.me;
  $('tMe').innerHTML = (V.team ? '<span class="tbadge" style="background:' + V.team.color + '">' + esc(V.team.name) + '</span>' : '') + esc(me.n) +
    (V.status === 'lobby' || V.status === 'teams' ? '' : (V.mode === 'score' ? ' · ' + (V.phase === 'placement' ? me.pl : me.sc) + '점' : (me.alive ? ' · 생존' : ' · 탈락')));
  if (V.reviveFx && V.reviveFx !== seenRevive) {
    if (seenRevive && me.alive && !wasAlive) { var d = document.createElement('div'); d.className = 'reviveFx pop'; d.textContent = '💫 패자부활!'; document.body.appendChild(d); SFX.revive(); FX.confetti(120); setTimeout(function () { d.remove(); }, 1800); }
    seenRevive = V.reviveFx;
  }
  wasAlive = me.alive;
  var key = V.status + ':' + (V.qp ? V.qp.no + ':' + V.qp.id : '') + ':' + V.gameNo + ':' + V.phase;
  if (key === lastKey && V.status === 'question') { updateQState(); return; }
  var prev = lastKey; lastKey = key;
  var same = prev === key;
  if (V.status === 'lobby') renderLobbyKid(same);
  else if (V.status === 'teams') renderTeamsKid(same);
  else if (V.status === 'ready') { if (!same) renderReady(); }
  else if (V.status === 'question') renderQ();
  else if (V.status === 'reveal') renderReveal(same ? key : prev);
  else if (V.status === 'final') renderFinal(same ? key : prev);
}

/* ── 대기실·팀 ── */
function keepInput() { var el = $('tname'); return el ? { v: el.value, f: document.activeElement === el } : null; }
function restoreInput(k) { var el = $('tname'); if (!el) return; if (k) { el.value = k.v; if (k.f) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } } else if (V.team && V.team.named) el.value = V.team.name; }
function teamBoxHtml() {
  var t = V.team;
  var h = '<div class="tbox fadein" style="--tc:' + t.color + '"><div class="muted">우리 팀</div><div class="tn">' + esc(t.name) + '</div>' +
    '<div>👑 리더 <b>' + esc(t.leaderName || '-') + '</b>' + (t.leader ? ' (나!)' : '') + '</div>' +
    '<div class="mem">' + t.members.map(function (n) { return '<span>' + esc(n) + '</span>'; }).join('') + '</div>';
  h = myAvatar() + h;
  if (t.leader) h += '<div class="lead">👑 <b>나는 팀 리더!</b> 팀 이름을 정해 줘<input id="tname" maxlength="12" placeholder="예: 번개독수리" onkeydown="if(event.key===\'Enter\')saveTeamName()"><button class="btn gold" style="width:100%" onclick="saveTeamName()">' + (t.named ? '팀 이름 바꾸기' : '팀 이름 정하기') + '</button><div class="err" id="tnErr"></div></div>';
  else if (!t.named) h += '<p class="muted">리더가 팀 이름을 정하고 있어요…</p>';
  return h + '</div>';
}
var pickingTeam = false;
function renderLobbyKid() {
  var k = keepInput();
  if (V.teamMode && V.teamJoin && V.teams && (!V.team || pickingTeam)) {
    $('main').innerHTML = '<div class="scr fadein" style="min-height:70vh"><h2 style="font-size:30px;margin:0">팀을 골라 주세요</h2><p class="muted">선생님이 정해 준 팀으로 들어가요</p>' +
      '<div class="tpick">' + V.teams.map(function (t) { return '<button style="background:' + t.color + '" onclick="pickTeam(\'' + t.id + '\')">' + esc(t.name) + '<small>' + t.n + '명</small></button>'; }).join('') + '</div>' +
      '<div class="err" id="tpErr"></div></div>';
    return;
  }
  if (V.team) {
    $('main').innerHTML = '<div class="scr" style="min-height:70vh">' + teamBoxHtml() +
      '<p class="muted" style="font-size:18px">선생님이 곧 시작해요 · 참가자 ' + V.count + '명' + (V.teamJoin ? ' · <a href="#" onclick="changeTeam();return false" style="color:var(--sub)">팀 바꾸기</a>' : '') + '</p></div>';
    restoreInput(k);
    return;
  }
  renderWait('선생님이 곧 시작해요', '참가자 ' + V.count + '명이 모였어요' + (V.teamMode ? ' · 팀전 준비 중' : ''));
}
function renderTeamsKid(same) {
  var k = keepInput();
  var fresh = V.teamFx && V.teamFx !== seenTeamFx;
  if (!V.team) { renderWait('팀을 나누는 중이에요', '잠시만 기다려 주세요'); return; }
  $('main').innerHTML = '<div class="scr" style="min-height:70vh">' +
    (fresh || !same ? '<h1 class="title pop" style="font-size:clamp(30px,7vw,48px)">너는 <span style="color:' + V.team.color + ';-webkit-text-fill-color:' + V.team.color + '">' + esc(V.team.name) + '</span>!</h1>' : '<h1 class="title" style="font-size:clamp(30px,7vw,48px)">팀 발표!</h1>') +
    teamBoxHtml() + '<p class="muted">선생님이 팀을 확정하면 본게임이 시작돼요</p></div>';
  restoreInput(k);
  if (fresh) { seenTeamFx = V.teamFx; SFX.fanfare(); FX.confetti(140); }
}
async function pickTeam(tid) {
  try { await FB.set(rp('pick/' + uid), tid); pickingTeam = false; SFX.submit(); $('main').innerHTML = '<div class="scr" style="min-height:70vh"><p class="muted">팀에 들어가는 중…</p></div>'; }
  catch (e) { if ($('tpErr')) $('tpErr').textContent = msgOf(e); }
}
function changeTeam() { pickingTeam = true; renderLobbyKid(); }
async function saveTeamName() {
  var el = $('tname'), v = el.value.trim();
  if (!v) { el.focus(); return; }
  try { await FB.set(rp('tname/' + V.team.id), v.slice(0, 12)); SFX.correct(); FX.burst(null, innerHeight * 0.4, 60); el.blur(); }
  catch (e) { if ($('tnErr')) $('tnErr').textContent = msgOf(e); }
}
function myAvatar(o) {
  var tm = V.team ? V.team.color : null;
  return '<div class="meav">' + AV.svg(Object.assign({ g: V.me.g, cap: tm, pose: 'show', face: 'smile', board: { kind: 'text', text: V.me.n } }, o || {})) + '</div>';
}
function renderWait(t, s) {
  $('main').innerHTML = '<div class="scr fadein" style="min-height:70vh">' + myAvatar() + '<h2 style="font-size:30px;margin:0">' + esc(t) + '</h2><p class="muted" style="font-size:20px">' + esc(s) + '</p>' +
    (V.status === 'lobby' ? '<button class="btn ghost" onclick="changeG()">🔄 캐릭터 바꾸기</button>' : '') + '</div>';
}
function renderReady() {
  if (V.phase === 'placement') {
    $('main').innerHTML = '<div class="scr fadein" style="min-height:70vh"><div class="pop">' + bellSVG(150) + '</div><h1 class="title">📝 배치고사</h1>' +
      '<p style="font-size:22px">문제 ' + V.total + '개 · 탈락 없어요!</p><p class="muted" style="font-size:18px">지금 실력을 보고 팀을 고르게 나눠요.<br>최선을 다해 풀어 봐요.</p></div>';
    SFX.fanfare(); return;
  }
  $('main').innerHTML = '<div class="scr fadein" style="min-height:70vh"><div class="pop">' + bellSVG(170) + '</div><h1 class="title">' + (V.teamMode ? '팀전 시작!' : '곧 시작해요!') + '</h1>' +
    (V.team ? '<p style="font-size:22px">우리 팀: <b style="color:' + V.team.color + '">' + esc(V.team.name) + '</b></p>' : '') +
    '<p class="muted" style="font-size:20px">문제 ' + V.total + '개 · ' + (V.mode === 'score' ? '점수제' : '틀리면 탈락!') + '</p></div>';
  SFX.fanfare();
}

/* ── 문제 ── */
function renderQ() {
  var qp = V.qp, me = V.me, body = '';
  curAns = V.myAns || ''; cdShown = -1; lastTick = -1;
  if (qp.type === '객관식') body = '<div class="opts">' + arr(qp.ch).map(function (c, i) { return c ? '<button class="opt" data-v="' + (i + 1) + '" onclick="send(\'' + (i + 1) + '\')"><b>' + '①②③④'[i] + '</b>' + esc(c) + '</button>' : ''; }).join('') + '</div>';
  else if (qp.type === 'OX') body = '<div class="oxrow"><button class="oxb o" data-v="O" onclick="send(\'O\')"><span>O</span></button><button class="oxb x" data-v="X" onclick="send(\'X\')"><span>X</span></button></div>';
  else body = '<div class="ans"><input id="txt" autocomplete="off" autocapitalize="off" maxlength="40" placeholder="정답을 쓰세요" onkeydown="if(event.key===\'Enter\')sendTxt()"><button class="btn gold" onclick="sendTxt()">제출</button></div>';
  $('main').innerHTML =
    '<div class="fadein">' +
    (V.mode === 'survival' && !me.alive ? '<div class="outban">' + (me.out === -1 ? '👀 게임 중간에 들어와서 관전 중이에요.' : '😢 탈락했어요.') + ' 연습으로 풀어 보세요! (결과에는 들어가지 않아요)' + (V.alive != null ? '<br>🔔 지금 살아남은 친구 <b>' + V.alive + '명</b>' + (V.count ? ' / ' + V.count + '명' : '') : '') + '</div>' : '') +
    '<div class="qhead">' + (V.phase === 'placement' ? '<span class="phasebadge">배치고사</span>' : '') + '<span class="no">문제 ' + qp.no + ' / ' + qp.total + '</span><span class="diff d' + qp.diff + '">' + qp.diff + '</span><span>' + esc(qp.type) + '</span></div>' +
    '<div class="qtext">' + esc(qp.q) + '</div>' +
    (qp.img ? '<img class="qimg" src="' + esc(qp.img) + '" alt="문제 그림" referrerpolicy="no-referrer">' : '') +
    '<div class="tbar" id="tbar"><i id="tfill" style="width:100%"></i></div><div class="tsec" id="tsec"></div>' +
    body + '<div class="state" id="state"></div></div>';
  if ($('txt') && curAns) $('txt').value = curAns;
  updateQState();
}
function updateQState() {
  if (!sending && V.myAns && V.myAns !== curAns) curAns = V.myAns;
  document.querySelectorAll('[data-v]').forEach(function (b) { b.classList.toggle('sel', b.dataset.v === curAns); });
  var st = $('state'); if (!st) return;
  if (curAns) { st.className = 'state done'; st.textContent = '✔ 제출했어요' + (V.qp.type === '단답' ? ': ' + curAns : '') + ' (시간 안에는 바꿀 수 있어요)'; }
  else if (st.className.indexOf('done') >= 0) { st.className = 'state'; st.textContent = ''; }
}
function sendTxt() { var v = $('txt').value.trim(); if (!v) { $('txt').focus(); return; } send(v.slice(0, 40)); $('txt').blur(); }
async function send(v) {
  if (!V || V.status !== 'question') return;
  if (sNow() < V.startAt) return;
  if (sNow() > V.deadline + 1200) { $('state').textContent = '⏰ 시간이 끝났어요!'; return; }
  if (sending) return; sending = true;
  var prevAns = curAns; curAns = v; updateQState(); SFX.submit();
  try { await FB.set(rp('answers/' + V.idx + '/' + uid), { a: v, at: FB.ts() }); }
  catch (e) {
    curAns = prevAns; updateQState();
    $('state').className = 'state'; $('state').textContent = sNow() > V.deadline ? '⏰ 시간이 끝나서 못 냈어요!' : '⚠️ 제출하지 못했어요. 다시 눌러 주세요.';
  }
  sending = false;
}
function frame() {
  raf = requestAnimationFrame(frame);
  if (!V || V.status !== 'question' || !$('tfill')) { $('cdown').classList.add('hidden'); return; }
  var t = sNow();
  if (t < V.startAt) {
    var n = Math.ceil((V.startAt - t) / 1000);
    $('cdown').classList.remove('hidden');
    if (cdShown !== n) { cdShown = n; $('cdnum').textContent = n; $('cdnum').style.animation = 'none'; void $('cdnum').offsetWidth; $('cdnum').style.animation = ''; }
    return;
  }
  if (cdShown !== 0) { cdShown = 0; $('cdown').classList.add('hidden'); if ($('txt')) $('txt').focus(); }
  var total = V.qp.sec * 1000, rem = Math.max(0, V.deadline - t), sec = Math.ceil(rem / 1000);
  $('tfill').style.width = Math.max(0, Math.min(100, 100 * rem / total)) + '%';   // 기기 시계가 어긋나도 막대가 넘치지 않게
  $('tbar').classList.toggle('warn', sec <= 5);
  $('tsec').textContent = rem > 0 ? sec + '초' : '⏰ 시간 끝!';
  if (sec !== lastTick) { lastTick = sec; if (sec <= 3 && sec > 0) SFX.tick(); }
  if (rem <= 0) {
    // 시간이 끝난 순간, 써 놓고 [제출]을 못 누른 단답은 그대로 낸다 (규칙이 마감 1.5초 뒤까지 받아 줌) — 다 쓰고도 '못 냈어요'가 되는 일이 잦았다
    var tx = $('txt');
    if (tx && !tx.disabled && !sending) { var tv = tx.value.trim().slice(0, 40); if (tv && tv !== curAns) send(tv); }
    document.querySelectorAll('[data-v],#txt,.ans button').forEach(function (b) { b.disabled = true; });
  }
}

/* ── 정답 공개 ── */
function renderReveal(prev) {
  var rv = V.rv, m = rv.mine, me = V.me, head, sub = '';
  var myBoard = AV.answerBoard(V.qp.type, m.ans, m.counted ? (m.ok ? 'ok' : 'no') : '');
  var meAv = '<div class="meav pop">' + AV.svg({ g: me.g, cap: V.team ? V.team.color : null, pose: (V.mode === 'survival' && !m.counted) ? 'out' : 'show', face: m.ok ? 'happy' : 'sad', board: myBoard }) + '</div>';
  if (m.ok) head = meAv + '<div class="rlabel" style="color:var(--ok)">⭕ 정답!</div>';
  else head = meAv + '<div class="rlabel shake" style="color:var(--bad)">❌ ' + (m.ans ? '아쉬워요' : '시간 안에 못 냈어요') + '</div>';
  if (V.mode === 'survival') {
    if (!m.counted) sub = '<p class="muted">연습 문제였어요 (관전 중)' + (V.alive != null ? ' · 🔔 살아남은 친구 ' + V.alive + '명' : '') + '</p>';
    else if (rv.allWrongSaved) sub = '<p style="color:var(--gold);font-weight:800;font-size:20px">모두 틀려서 이번엔 아무도 탈락하지 않아요!</p>';
    else if (!m.ok) sub = '<p style="color:var(--bad);font-weight:800;font-size:20px">탈락했어요. 패자부활을 기다려요!</p>';
    else sub = '<p style="color:var(--ok);font-weight:800;font-size:20px">살아남았어요! 생존 ' + V.alive + '명</p>';
  } else if (m.ok && m.counted) sub = '<p style="color:var(--gold);font-weight:800;font-size:20px">+' + (PTS[V.qp.diff] || 1) + '점! 지금 ' + (V.phase === 'placement' ? me.pl : me.sc) + '점</p>';
  $('main').innerHTML = '<div class="scr" style="min-height:auto;padding-top:10px">' + head + sub +
    '<div class="card fadein"><div class="l">정답</div><div class="v">' + esc(rv.answer) + '</div>' + (rv.alts.length ? '<div class="muted" style="font-size:14px">함께 인정: ' + esc(rv.alts.join(', ')) + '</div>' : '') +
    (m.ans ? '<div class="l" style="margin-top:8px">내 답</div><div style="font-size:20px">' + esc(ansLabel(m.ans)) + '</div>' : '') + '</div>' +
    (rv.exp ? '<div class="card fadein" style="animation-delay:.3s"><div class="l">해설</div><div class="exp">' + esc(rv.exp) + '</div></div>' : '') +
    '<p class="muted">맞힌 사람 ' + rv.correct + '명 · 틀린 사람 ' + rv.wrong + '명</p>' + myTeamLine() + '</div>';
  if (prev.indexOf('question') === 0 || prev === '') { if (m.ok) { SFX.correct(); FX.burst(null, innerHeight * 0.25, 80); } else SFX.wrong(); }
}
function ansLabel(a) { return V.qp && V.qp.type === '객관식' && /^[1-4]$/.test(a) ? '①②③④'[+a - 1] + ' ' + (arr(V.qp.ch)[+a - 1] || '') : a; }
function myTeamLine() {
  if (!V.standings || !V.team) return '';
  var t = V.standings.find(function (x) { return x.id === V.team.id; }); if (!t) return '';
  return '<div class="mytm">우리 팀 <b style="color:' + t.color + '">' + esc(t.name) + '</b> · 평균 ' + t.avg + '점 · <b>' + tRank(V.standings, t) + '위</b> / ' + V.standings.length + '팀</div>';
}

/* ── 최종 결과 ── */
function renderFinal(prev) {
  var me = V.me, head;
  if (V.teamMode && V.standings && V.team) {
    var mine = V.standings.find(function (t) { return t.id === V.team.id; }) || V.standings[0];
    var rk = tRank(V.standings, mine), won = rk === 1;
    var coWin = V.standings.filter(function (t) { return t.avg === V.standings[0].avg; }).length > 1;
    $('main').innerHTML = '<div class="scr" style="min-height:auto">' +
      (won ? '<div class="pop">' + bellSVG(190) + '</div><h1 class="title">우리 팀 ' + (coWin ? '공동 우승' : '우승') + '! 🏆</h1>' : '<div class="pop">' + bellSVG(120) + '</div><h1 class="title" style="font-size:44px">우리 팀 ' + rk + '위!</h1>') +
      '<p style="font-size:20px">나는 ' + me.sc + '점 · 맞힌 문제 ' + me.ok + '개</p>' +
      '<table class="rank">' + V.standings.map(function (t) { return '<tr class="' + (t.id === V.team.id ? 'me' : '') + '"><td>' + tRank(V.standings, t) + '</td><td style="color:' + t.color + '">' + esc(t.name) + '</td><td>평균 ' + t.avg + '점</td></tr>'; }).join('') + '</table>' +
      '<p class="muted">선생님이 새 게임을 시작하면 자동으로 이어져요.</p></div>';
    if (prev !== lastKey && won) { SFX.fanfare(); setTimeout(function () { SFX.bell(2); }, 1400); FX.confetti(220); }
    return;
  }
  var win = V.mode === 'survival' ? me.alive : V.myRank === 1;
  if (V.mode === 'survival' && me.alive) head = '<div class="meav pop">' + AV.svg({ g: me.g, pose: 'cheer', face: 'happy', board: { kind: 'text', text: '골든벨!' } }) + '</div><h1 class="title">골든벨을 울렸어요!</h1><p style="font-size:22px">끝까지 살아남았어요. 정말 대단해요! 🎉</p>';
  else if (V.mode === 'survival') head = '<div class="pop">' + bellSVG(120) + '</div><h1 class="title" style="font-size:44px">수고했어요!</h1><p class="muted" style="font-size:20px">맞힌 문제 ' + me.ok + '개. 다음엔 골든벨에 도전!</p>';
  else head = '<div class="pop">' + bellSVG(150) + '</div><h1 class="title" style="font-size:44px">' + V.myRank + '등!</h1><p style="font-size:22px">' + me.sc + '점 · 맞힌 문제 ' + me.ok + '개</p>';
  $('main').innerHTML = '<div class="scr" style="min-height:auto">' + head +
    '<table class="rank">' + V.rank.map(function (p, i) { return '<tr class="' + (p.pid === uid ? 'me' : '') + '"><td>' + (i + 1) + '</td><td>' + esc(p.n) + '</td><td>' + (V.mode === 'survival' ? (p.alive ? '🔔 생존' : '맞힘 ' + p.ok) : p.sc + '점') + '</td></tr>'; }).join('') + '</table>' +
    '<p class="muted">선생님이 새 게임을 시작하면 자동으로 이어져요.</p></div>';
  if (prev !== lastKey && win) { SFX.fanfare(); setTimeout(function () { SFX.bell(2); }, 1400); FX.confetti(220); }
}

function toggleMute() { SFX.setMute(!SFX.isMuted()); $('muteBtn').textContent = SFX.isMuted() ? '🔇' : '🔊'; }

/* ── 시작: 같은 기기로 같은 방에 있었으면 자동으로 다시 들어간다 ── */
fbReady.then(function () {
  var c = qs('r') || store('gb_lastroom');
  if (!c || store('gb_lastroom') !== c) return;
  $('room').value = c;
  // 학급 명단으로 들어왔던 기기는 이름을 기억해 두지 않아서 새로고침하면 입장 화면에 멈췄다 → 명단에서 내가 잡은 이름이 있으면 그대로 다시 입장
  loadCls().then(function () { if (CLS ? !!selHs : !!store('gb_name')) join(); });
}, function (e) { fbFail(e, $('scrJoin')); });
