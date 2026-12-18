/**
 * 도전! 골든벨 — 진행(교사) 화면 (여러 과목 종합 골든벨)
 *
 * 원본 GAS 판과 달라진 점
 *   - 원본은 1.2초마다 서버에 물어봤지만(hostPoll), 여기서는 Firebase가 바뀔 때마다 바로 알려 준다(onValue)
 *   - 원본의 서버 함수(hostNext, hostReveal …)는 이 파일의 OPS가 대신한다. 진행 기기가 계산해서 Firebase에 쓴다
 *   - 화면 그리기(render*)는 원본과 거의 같다. 원본의 V(서버가 준 상태)를 makeV()가 Firebase 데이터로 만들어 준다
 *
 * Firebase 경로 (자세한 건 CLAUDE.md)
 *   roomMeta/{방}  이름·게임 횟수        rooms/{방}/live  진행 상태(학생이 보는 것)
 *   rooms/{방}/roster/{uid} 학생 이름    rooms/{방}/stats/{uid} 생존·점수·팀
 *   rooms/{방}/answers/{문항}/{uid} 답   used/{방}/{문제ID} 출제기록   results/{방}/{게임} 결과기록
 */
'use strict';
var code = null, R = null, M = null, USED = {}, V = null, offs = [], scope = null, roomCache = {};
var busy = false, autoRevealFired = -1, lastTickSec = -1, raf = 0, cdShown = -1, lastKey = '', lastTeamFx = 0, revealing = false;

function show(id) { ['scrLogin', 'scrRooms', 'scrRoom'].forEach(function (s) { $(s).classList.toggle('hidden', s !== id); }); }
function err(e) {
  var m = (e && (e.code || e.message)) || String(e);
  if (/permission|PERMISSION/.test(m)) m = '권한이 없어요. 교사 비밀번호로 다시 로그인해 주세요.';
  toast('⚠️ ' + m, 5000);
  console.error(e);
}
function rp(sub) { return 'rooms/' + code + (sub ? '/' + sub : ''); }
function today() { var d = new Date(); return d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate(); }
function baseUrl() { return location.origin + location.pathname.replace(/[^/]*$/, ''); }
function studentUrl(c) { return baseUrl() + '?r=' + c + (FB.fbParam ? '&fb=' + encodeURIComponent(FB.fbParam) : ''); }

/* ════════════ 로그인 (교사 비밀번호) ════════════
 * Firebase에 secret/pin(아무도 못 읽음)이 있고, 내 기기 hosts/{uid}에 같은 값을 쓰면 교사로 인정된다(보안 규칙이 비교). */
async function isHostNow() { try { await FB.get('roomMeta'); return true; } catch (e) { return false; } }
async function login() {
  SFX.unlock();
  var pin = $('pin').value.trim();
  if (pin.length < 4) { toast('비밀번호는 4자 이상이에요.'); return; }
  try {
    await FB.set('hosts/' + FB.uid, pin);
    if (await isHostNow()) { SFX.bell(1); afterLogin(); return; }
    $('pin').classList.add('shake'); setTimeout(function () { $('pin').classList.remove('shake'); }, 500);
    toast('비밀번호가 맞지 않아요. 처음 쓰는 Firebase라면 아래 [처음 비밀번호 정하기]를 눌러 주세요.', 5000);
  } catch (e) { err(e); }
}
async function firstPin() {
  var a = await AK.prompt('새 교사 비밀번호 (4자 이상, 숫자·글자 모두 가능)', { password: true }); if (!a) return;
  a = a.trim(); if (a.length < 4) { toast('4자 이상으로 정해 주세요.'); return; }
  var b = await AK.prompt('한 번 더 입력해 주세요', { password: true }); if (b == null) return;
  if (a !== b.trim()) { toast('두 번 입력한 비밀번호가 달라요.'); return; }
  try {
    await FB.set('secret/pin', a);
    await FB.set('hosts/' + FB.uid, a);
    toast('비밀번호를 정했어요! 잊지 않게 적어 두세요.');
    afterLogin();
  } catch (e) {
    if (/permission/i.test(String(e.code || e.message))) toast('이미 비밀번호가 정해져 있어요. 그 비밀번호로 로그인해 주세요.', 5000); else err(e);
  }
}
async function changePin() {
  var a = await AK.prompt('바꿀 새 비밀번호 (4자 이상)', { password: true }); if (!a) return;
  a = a.trim(); if (a.length < 4) { toast('4자 이상으로 정해 주세요.'); return; }
  var b = await AK.prompt('한 번 더 입력해 주세요', { password: true }); if (b == null || a !== b.trim()) { toast('두 번 입력한 비밀번호가 달라요.'); return; }
  try {
    await FB.update('', (function () { var o = {}; o['secret/pin'] = a; o['hosts/' + FB.uid] = a; return o; })());
    toast('비밀번호를 바꿨어요. 다른 기기에서는 새 비밀번호로 다시 로그인해야 해요.', 5000);
  } catch (e) { err(e); }
}
async function logout() {
  if (!await AK.confirm('이 기기에서 로그아웃할까요?')) return;
  try { await FB.remove('hosts/' + FB.uid); } catch (e) {}
  leaveRoom(); show('scrLogin');
}
async function afterLogin() {
  try {
    var b = (await FB.get('bank')) || {};
    var r = Bank.load(b.custom, b.alts);
    syncPractice(b);   // 혼자 연습용 사본(practice/)도 최신으로
    if (!r.total) toast('문제은행이 비어 있어요. data/questions.js를 확인해 주세요.', 6000);
    else if (r.bad) toast('형식이 맞지 않는 문제 ' + r.bad + '개는 빠졌어요 (콘솔에서 확인).', 5000);
  } catch (e) { err(e); }
  var want = new URLSearchParams(location.search).get('room') || store('gb_hostroom');
  toRooms(want);
}

/* ════════════ 방 목록 ════════════ */
function leaveRoom() {
  offs.forEach(function (f) { try { f(); } catch (e) {} }); offs = [];
  code = null; R = null; M = null; V = null; USED = {}; lastKey = '';
  store('gb_hostroom', null);
}
async function toRooms(openCode) {
  leaveRoom(); show('scrRooms');
  $('roomList').innerHTML = '<p class="muted">불러오는 중…</p>';
  try {
    roomCache = (await FB.get('roomMeta')) || {};
    if (openCode && roomCache[openCode]) { openRoom(openCode); return; }
    var codes = Object.keys(roomCache).sort(function (a, b) { return (roomCache[b].created || 0) - (roomCache[a].created || 0); });
    $('roomList').innerHTML = codes.length ? codes.map(function (c) {
      var r = roomCache[c];
      return '<div class="room" onclick="openRoom(\'' + c + '\')"><button class="del" title="방 삭제" onclick="event.stopPropagation();deleteRoom(\'' + c + '\')">🗑</button>' +
        '<button class="res" title="결과 기록" onclick="event.stopPropagation();showResults(\'' + c + '\')">📊</button><b>' + esc(r.name) + '</b><div class="c">' + c + '</div>' +
        '<small>진행 ' + (r.games || 0) + '회 · 출제된 문제 ' + (r.used || 0) + '개' + (r.last ? ' · 마지막 ' + esc(r.last) : '') + '</small></div>';
    }).join('') : '<p class="muted">아직 방이 없어요. 위에서 방을 만들어 주세요.</p>';
  } catch (e) { err(e); $('roomList').innerHTML = ''; }
}
async function createRoom() {
  var nm = $('newRoom').value.trim();
  if (!nm) { toast('방 이름을 입력해 주세요.'); return; }
  if (nm.length > 30) { toast('방 이름은 30자까지예요.'); return; }
  try {
    var c, tries = 0;
    do { c = String(1000 + Math.floor(Math.random() * 9000)); tries++; } while (roomCache[c] && tries < 50);
    if (roomCache[c]) { toast('빈 방 코드를 찾지 못했어요. 안 쓰는 방을 지워 주세요.'); return; }
    var up = {};
    up['roomMeta/' + c] = { name: nm, created: FB.ts(), games: 0, used: 0, last: '' };
    up['rooms/' + c + '/live'] = { status: 'lobby', phase: 'main', gameNo: 0, teamMode: false, teamJoin: false };
    await FB.update('', up);
    $('newRoom').value = '';
    roomCache[c] = { name: nm };
    openRoom(c);
  } catch (e) { err(e); }
}
async function deleteRoom(c) {
  var nm = (roomCache[c] || {}).name || '';
  if (!await AK.confirm('[' + nm + '] 방(' + c + ')을 삭제할까요?\n\n· 이 방의 출제기록(중복방지 기록)도 함께 지워져요.\n· 게임 결과 기록은 남아요.\n· 지금 접속 중인 학생은 방에서 나가게 돼요.')) return;
  try {
    var up = {}; up['roomMeta/' + c] = null; up['rooms/' + c] = null; up['used/' + c] = null;
    await FB.update('', up);
    toast('방을 삭제했어요.'); toRooms();
  } catch (e) { err(e); }
}
async function showResults(c) {
  var nm = (roomCache[c] || {}).name || c;
  $('resTitle').textContent = nm + ' (' + c + ') 결과 기록';
  $('resBody').innerHTML = '<p class="muted">불러오는 중…</p>';
  $('resModal').classList.remove('hidden');
  try {
    var all = (await FB.get('results/' + c)) || {};
    var games = Object.keys(all).sort(function (a, b) { return b - a; });
    if (!games.length) { $('resBody').innerHTML = '<p class="muted">아직 끝난 게임이 없어요.</p>'; return; }
    $('resBody').innerHTML = games.map(function (g) {
      var G = all[g], rows = Object.keys(G.rows || {}).map(function (u) { return G.rows[u]; });
      rows.sort(function (a, b) { return (b.alive ? 1 : 0) - (a.alive ? 1 : 0) || (b.sc || 0) - (a.sc || 0) || (b.ok || 0) - (a.ok || 0); });
      if (G.mode === 'score') rows.sort(function (a, b) { return (b.sc || 0) - (a.sc || 0) || (b.ok || 0) - (a.ok || 0); });
      return '<div class="gamehead">' + g + '번째 게임 · ' + esc(G.date || '') + ' · ' + (G.teamMode ? '팀전' : (G.mode === 'score' ? '점수제' : '탈락제')) + ' · ' + (G.total || 0) + '문제</div>' +
        '<table class="restbl"><tr><th>이름</th>' + (G.teamMode ? '<th>팀</th>' : '') + '<th>맞힘</th><th>점수</th><th>최종 생존</th><th>탈락 문항</th></tr>' +
        rows.map(function (r) {
          return '<tr><td>' + esc(r.n) + '</td>' + (G.teamMode ? '<td>' + esc(r.team || '') + '</td>' : '') + '<td>' + (r.ok || 0) + '</td><td>' + (r.sc || 0) + '</td><td>' + (r.alive ? 'O' : 'X') + '</td><td>' + (r.out > 0 ? r.out : '') + '</td></tr>';
        }).join('') + '</table>';
    }).join('');
  } catch (e) { err(e); }
}

/* ════════════ 방 열기: Firebase 구독 ════════════ */
function openRoom(c) {
  SFX.unlock();
  leaveRoom();
  code = c; scope = null; store('gb_hostroom', c);
  show('scrRoom');
  $('stage').innerHTML = '<div class="center"><p class="muted">방 불러오는 중…</p></div>';
  offs.push(FB.on('roomMeta/' + c, function (m) {
    if (code !== c) return;
    if (!m) { toast('방이 삭제됐어요.'); toRooms(); return; }
    M = m; if (R) onData();
  }, err));
  offs.push(FB.on('used/' + c, function (u) { if (code !== c) return; USED = u || {}; }, err));
  offs.push(FB.on('rooms/' + c, function (r) { if (code !== c) return; R = r || {}; if (M) onData(); }, err));
  if (!raf) raf = requestAnimationFrame(frame);
}
function onData() {
  if (!R.live) { FB.update(rp('live'), { status: 'lobby', phase: 'main', gameNo: M.games || 0, teamMode: false, teamJoin: false }); return; }
  V = makeV();
  reconcile();
  render(false);
}

/** Firebase 데이터 → 원본 GAS의 V와 같은 모양 */
function makeV() {
  var L = R.live, roster = R.roster || {}, stats = R.stats || {};
  var players = {};
  Object.keys(roster).forEach(function (u) {
    var s = stats[u] || {};
    players[u] = { n: roster[u].n, g: roster[u].g === 'f' ? 'f' : 'm', j: roster[u].j || 0, hs: roster[u].hs || '', alive: s.alive !== false, out: s.out || 0, ok: s.ok || 0, sc: s.sc || 0, pl: s.pl || 0, t: s.t || '' };
  });
  var teamsObj = L.teams || {};
  var teams = Object.keys(teamsObj).map(function (id) { var t = teamsObj[id]; return { id: id, name: t.name, color: t.color, leader: t.leader || '', named: !!t.named, o: t.o || 0 }; })
    .sort(function (a, b) { return a.o - b.o; });
  var ans = (R.answers && L.idx != null && R.answers[L.idx]) || {};
  return {
    code: code, name: M.name, gameNo: L.gameNo || 0, status: L.status || 'lobby', phase: L.phase || 'main',
    idx: L.idx == null ? -1 : L.idx, total: L.total || 0, qids: arr(L.qids), qp: L.qp || null, startAt: L.startAt || 0, deadline: L.deadline || 0,
    cfg: L.cfg || {}, rv: L.rv ? Object.assign({ outNow: [], groups: [], res: {} }, L.rv, { outNow: arr(L.rv.outNow), groups: arr(L.rv.groups), teams: arr(L.rv.teams) }) : null,
    teamMode: !!L.teamMode, teamJoin: !!L.teamJoin, teams: teams, teamFx: L.teamFx || 0, teamSpread: L.teamSpread,
    standings: arr(L.standings), played: L.played || 0, players: players,
    submitted: Object.keys(ans).filter(function (u) { return players[u]; })
  };
}

/** 학생이 한 일(새로 입장·팀 고르기·팀 이름 정하기)을 진행 상태에 반영 */
function reconcile() {
  if (busy) return;
  var up = {}, st = R.stats || {}, roster = R.roster || {}, L = R.live;
  var inGame = ['ready', 'question', 'reveal'].indexOf(L.status) >= 0;
  Object.keys(roster).forEach(function (u) {
    if (!st[u]) {
      var spectator = inGame && L.phase !== 'placement' && (L.cfg || {}).mode === 'survival';
      up['stats/' + u] = { alive: !spectator, out: spectator ? -1 : 0, ok: 0, sc: 0, pl: 0, t: '' };
    }
  });
  if (L.status === 'lobby' && L.teamMode && L.teamJoin) {
    Object.keys(R.pick || {}).forEach(function (u) {
      var tid = R.pick[u];
      if (!roster[u] || !(L.teams || {})[tid]) return;
      if (up['stats/' + u]) up['stats/' + u].t = tid;          // 방금 만든 기록에 바로 넣는다 (같은 update에서 하위 경로를 겹쳐 쓰면 SDK가 거부)
      else if (st[u] && st[u].t !== tid) up['stats/' + u + '/t'] = tid;
    });
  }
  Object.keys(R.tname || {}).forEach(function (tid) {
    var t = (L.teams || {})[tid], nm = String(R.tname[tid] || '').trim().slice(0, 12);
    if (t && nm && (t.name !== nm || !t.named)) { up['live/teams/' + tid + '/name'] = nm; up['live/teams/' + tid + '/named'] = true; }
    up['tname/' + tid] = null;
  });
  if (Object.keys(up).length) FB.update(rp(), up).catch(err);
}

/* ════════════ 진행 동작 (원본 서버 함수를 대신함) ════════════ */
async function act(name) {
  var args = Array.prototype.slice.call(arguments, 1);
  if (busy || !code || !R) return;
  busy = true;
  try {
    var r = await OPS[name].apply(null, args);
    if (r && r.notes && r.notes.length) toast(r.notes.join('\n'), 6000);
    return r;
  } catch (e) { err(e); } finally { busy = false; }
}
function plist() { return Object.keys(V.players).map(function (pid) { return Object.assign({ pid: pid }, V.players[pid]); }).sort(function (a, b) { return a.j - b.j; }); }
function teamSizes() { var n = {}; V.teams.forEach(function (t) { n[t.id] = 0; }); plist().forEach(function (p) { if (n[p.t] != null) n[p.t]++; }); return n; }
function makeTeams(n) {
  var old = R.live.teams || {}, t = {};
  for (var i = 0; i < n; i++) {
    var id = 't' + (i + 1), o = old[id];
    t[id] = { name: o ? o.name : (i + 1) + '팀', color: TEAM_COLORS[i % TEAM_COLORS.length], leader: o ? (o.leader || '') : '', named: o ? !!o.named : false, o: i };
  }
  return t;
}
/** 실력이 고르게 팀 나누기: 배치고사 점수 순으로 ㄹ자(뱀) 배정. jitter가 있으면 비슷한 점수끼리 섞는다 */
function balance(teamIds, players, jitter) {
  var ps = players.map(function (p) { return { pid: p.pid, pl: p.pl || 0, k: (p.pl || 0) + Math.random() * (jitter || 0.01) }; })
    .sort(function (a, b) { return b.k - a.k; });
  var asg = {}, sums = {}, cnt = {}, n = teamIds.length;
  teamIds.forEach(function (id) { sums[id] = 0; cnt[id] = 0; });
  ps.forEach(function (p, i) {
    var r = Math.floor(i / n), c = i % n, id = teamIds[r % 2 ? n - 1 - c : c];
    asg[p.pid] = id; sums[id] += p.pl; cnt[id]++;
  });
  var avgs = teamIds.map(function (id) { return cnt[id] ? sums[id] / cnt[id] : 0; });
  return { asg: asg, spread: Math.round((Math.max.apply(null, avgs) - Math.min.apply(null, avgs)) * 10) / 10 };
}
function leadersFor(asg, players) {
  var best = {};
  players.forEach(function (p) { var t = asg[p.pid]; if (!t) return; if (!best[t] || (p.pl || 0) > (best[t].pl || 0)) best[t] = p; });
  return best;
}
function teamUpdates(up, res) {
  var ps = plist(), leaders = leadersFor(res.asg, ps.map(function (p) { return Object.assign({}, p, { pl: p.pl }); }));
  ps.forEach(function (p) { up['stats/' + p.pid + '/t'] = res.asg[p.pid] || ''; });
  V.teams.forEach(function (t) { up['live/teams/' + t.id + '/leader'] = leaders[t.id] ? leaders[t.id].pid : ''; });
  up['live/teamSpread'] = res.spread;
}
function resetStats(up, keepPl) {
  plist().forEach(function (p) {
    up['stats/' + p.pid + '/alive'] = true; up['stats/' + p.pid + '/out'] = 0;
    up['stats/' + p.pid + '/ok'] = 0; up['stats/' + p.pid + '/sc'] = 0;
    if (!keepPl) up['stats/' + p.pid + '/pl'] = 0;
  });
}
function standingsNow(statsOverride) {
  var st = statsOverride || R.stats || {};
  return standingsOf(R.live.teams, R.roster, st).map(function (t) { return { id: t.id, name: t.name, color: t.color, avg: t.avg, sum: t.sum, n: t.n }; });
}

var OPS = {
  /* 개인전/팀전 바꾸기, 팀 수, 학생이 팀 고르기 */
  hostSetTeams: async function (on, n, join) {
    var up = {};
    if (on) {
      var teams = makeTeams(n);
      up['live/teams'] = teams; up['live/teamMode'] = true; up['live/teamJoin'] = !!join;
      plist().forEach(function (p) { if (p.t && !teams[p.t]) up['stats/' + p.pid + '/t'] = ''; });
      // 리더가 그 팀에 없으면 비운다 (live/teams를 통째로 쓰므로 하위 경로를 따로 쓰면 안 된다)
      Object.keys(teams).forEach(function (id) { if (teams[id].leader && !(V.players[teams[id].leader] && V.players[teams[id].leader].t === id)) teams[id].leader = ''; });
      if (!join) up['pick'] = null;
    } else {
      up['live/teamMode'] = false; up['live/teamJoin'] = false; up['pick'] = null;
      plist().forEach(function (p) { if (p.t) up['stats/' + p.pid + '/t'] = ''; });
    }
    await FB.update(rp(), up);
  },
  hostRenameTeam: async function (tid, nm) {
    var up = {}; up['live/teams/' + tid + '/name'] = nm.slice(0, 12); up['live/teams/' + tid + '/named'] = true;
    await FB.update(rp(), up);
  },
  hostMovePlayer: async function (pid, tid) {
    var up = {}; up['stats/' + pid + '/t'] = tid || '';
    var old = V.players[pid] && V.players[pid].t;
    if (old && (R.live.teams[old] || {}).leader === pid) up['live/teams/' + old + '/leader'] = '';
    if (tid && !(R.live.teams[tid] || {}).leader) up['live/teams/' + tid + '/leader'] = pid;
    if (R.pick && R.pick[pid]) up['pick/' + pid] = null;
    await FB.update(rp(), up);
  },
  hostSetLeader: async function (pid) {
    var t = V.players[pid] && V.players[pid].t; if (!t) return;
    var up = {}; up['live/teams/' + t + '/leader'] = pid; await FB.update(rp(), up);
  },
  hostKick: async function (pid) {
    var up = {}; up['roster/' + pid] = null; up['stats/' + pid] = null; up['pick/' + pid] = null; up['kicked/' + pid] = true;
    // 학급 명단 입장: 내보낸 학생이 잡고 있던 이름을 풀어 준다(다른 기기로 다시 고를 수 있게)
    var hs = V.players[pid] && V.players[pid].hs; if (hs && R.claim && R.claim[hs] === pid) up['claim/' + hs] = null;
    V.teams.forEach(function (t) { if (t.leader === pid) up['live/teams/' + t.id + '/leader'] = ''; });
    await FB.update(rp(), up);
  },

  /* 배치고사 시작 (탈락 없음, 점수로 팀 편성) */
  hostStartPlacement: async function (o) {
    var c = Math.max(3, Math.min(30, +o.count || 9)), base = Math.floor(c / 3), rest = c % 3;
    var counts = { 하: base + (rest > 0 ? 1 : 0), 중: base + (rest > 1 ? 1 : 0), 상: base };
    var pk = Bank.pick({ lessons: o.lessons, counts: counts, order: 'diff', fillUsed: true, mix: o.mix }, USED);
    if (!pk.ids.length) return { notes: ['고른 범위에 문제가 없어요.'] };
    var up = {}, gameNo = (M.games || 0) + 1;
    if (!V.teams.length || V.teams.length !== o.teamCount) up['live/teams'] = makeTeams(o.teamCount);
    up['live/teamMode'] = true;
    resetStats(up, false);
    Object.assign(up, liveStart('placement', gameNo, { mode: 'score', time: o.time, autoReveal: o.autoReveal, allIn: o.allIn !== false, saveAll: false }, pk.ids));
    await FB.update(rp(), up);
    await FB.update('roomMeta/' + code, { games: gameNo, last: today() });
    return { notes: pk.notes };
  },

  /* 본게임 시작 */
  hostStartGame: async function (cfg) {
    var pk = Bank.pick(cfg, USED);
    if (!pk.ids.length) return { notes: ['고른 범위에 낼 수 있는 문제가 없어요. [새 문제가 모자라면 이미 낸 문제로 채우기]를 켜거나 출제기록을 초기화해 주세요.'] };
    var up = {}, gameNo = (M.games || 0) + 1, c = Object.assign({}, cfg);
    if (V.teamMode) {
      c.mode = 'score';
      // 팀 없는 학생은 인원이 가장 적은 팀으로
      var sizes = teamSizes();
      plist().forEach(function (p) {
        if (sizes[p.t] != null) return;
        var tid = V.teams.slice().sort(function (a, b) { return sizes[a.id] - sizes[b.id] || a.o - b.o; })[0].id;
        sizes[tid]++; up['stats/' + p.pid + '/t'] = tid; p.t = tid;
        if (!(R.live.teams[tid] || {}).leader && !up['live/teams/' + tid + '/leader']) up['live/teams/' + tid + '/leader'] = p.pid;
      });
    }
    resetStats(up, true);
    Object.assign(up, liveStart('main', gameNo, c, pk.ids));
    await FB.update(rp(), up);
    await FB.update('roomMeta/' + code, { games: gameNo, last: today() });
    return { notes: pk.notes };
  },

  /* 다음 문제 (마지막이면 결과로) */
  hostNext: async function () {
    var L = R.live;
    if (L.status !== 'ready' && L.status !== 'reveal') return;
    var qids = arr(L.qids), next = (L.idx == null ? -1 : L.idx) + 1;
    while (next < qids.length && !Bank.get(qids[next])) next++;   // 문제은행에서 지워진 문제는 건너뜀
    if (next >= qids.length) return OPS.hostEndGame();
    var q = Bank.get(qids[next]), cfg = L.cfg || {};
    var sec = Math.max(5, Math.min(180, +((cfg.time || {})[q.diff]) || ({ 하: 20, 중: 30, 상: 40 })[q.diff]));
    var startAt = sNow() + 3000;
    var up = { 'live/status': 'question', 'live/idx': next, 'live/ik': String(next), 'live/qp': Bank.pub(q, next + 1, qids.length, sec),
      'live/startAt': startAt, 'live/deadline': startAt + sec * 1000, 'live/rv': null };
    await FB.update(rp(), up);
    if (!USED[q.id]) {
      var u = {}; u['used/' + code + '/' + q.id] = L.gameNo || 1;
      u['roomMeta/' + code + '/used'] = Object.keys(USED).length + 1;
      await FB.update('', u);
    }
  },

  /* 정답 공개: 채점하고 탈락·점수 반영 */
  hostReveal: async function () {
    var L = R.live; if (L.status !== 'question') return;
    var q = Bank.get(arr(L.qids)[L.idx]); if (!q) return;
    var answers = (await FB.get(rp('answers/' + L.idx))) || {};
    var stats = JSON.parse(JSON.stringify(R.stats || {})), roster = R.roster || {};
    var mode = L.phase === 'placement' ? 'score' : ((L.cfg || {}).mode || 'survival');
    var pts = PTS[q.diff] || 1, res = {}, correct = 0, wrong = 0, wrongIds = [], groups = {}, gorder = [];
    Object.keys(roster).forEach(function (u) {
      var s = stats[u] || (stats[u] = { alive: true, out: 0, ok: 0, sc: 0, pl: 0, t: '' });
      var counted = mode === 'score' || s.alive !== false;
      var a = answers[u] ? String(answers[u].a) : '';
      var ok = Bank.isRight(q, a);
      res[u] = [ok ? 1 : 0, a, counted ? 1 : 0];
      // 답 묶음 (진행 화면의 '학생들이 쓴 답')
      var key = a ? (q.type === '단답' ? Bank.norm(a) : a) : '(미제출)';
      if (!groups[key]) { groups[key] = { key: key, text: a ? (q.type === '객관식' ? MARKS[+a - 1] + ' ' + (q.ch[+a - 1] || '') : a) : '(미제출)', count: 0, ok: ok }; gorder.push(key); }
      groups[key].count++;
      if (!counted) return;
      if (ok) correct++; else { wrong++; wrongIds.push(u); }
    });
    var allWrongSaved = false, outNow = [];
    var up = {};
    Object.keys(roster).forEach(function (u) {
      var s = stats[u], r = res[u]; if (!r[2]) return;
      if (r[0]) {
        s.ok = (s.ok || 0) + 1;
        if (L.phase === 'placement') s.pl = (s.pl || 0) + pts; else s.sc = (s.sc || 0) + pts;
      }
    });
    if (mode === 'survival') {
      if ((L.cfg || {}).saveAll !== false && correct === 0 && wrong > 0) allWrongSaved = true;
      else wrongIds.forEach(function (u) { stats[u].alive = false; stats[u].out = L.idx + 1; outNow.push(u); });
    }
    Object.keys(roster).forEach(function (u) { up['stats/' + u] = stats[u]; });
    var gl = gorder.map(function (k) { return groups[k]; }).sort(function (a, b) { return (b.ok - a.ok) || (b.count - a.count); });
    var rv = { answer: Bank.answerText(q), alts: q.type === '단답' ? q.alts : [], exp: q.exp, correct: correct, wrong: wrong,
      allWrongSaved: allWrongSaved, outNow: outNow, res: res, groups: gl };
    if (L.teamMode && L.phase !== 'placement') rv.teams = standingsNow(stats);
    up['live/rv'] = rv; up['live/status'] = 'reveal'; up['live/played'] = L.idx + 1;
    await FB.update(rp(), up);
  },

  /* 단답형 정답 인정 */
  hostAccept: async function (key, addToBank) {
    var L = R.live; if (L.status !== 'reveal' || !L.rv) return;
    var q = Bank.get(arr(L.qids)[L.idx]); if (!q) return;
    var rv = JSON.parse(JSON.stringify(L.rv)), stats = R.stats || {}, pts = PTS[q.diff] || 1, up = {}, text = '';
    rv.outNow = arr(rv.outNow); rv.groups = arr(rv.groups); rv.res = rv.res || {};
    Object.keys(rv.res).forEach(function (u) {
      var r = rv.res[u]; if (r[0] || !r[1] || Bank.norm(r[1]) !== key || !stats[u]) return;
      text = text || r[1];
      r[0] = 1;
      if (!r[2]) return;
      rv.correct++; rv.wrong--;
      var s = stats[u];
      up['stats/' + u + '/ok'] = (s.ok || 0) + 1;
      if (L.phase === 'placement') up['stats/' + u + '/pl'] = (s.pl || 0) + pts; else up['stats/' + u + '/sc'] = (s.sc || 0) + pts;
      var i = rv.outNow.indexOf(u);
      if (i >= 0) { rv.outNow.splice(i, 1); up['stats/' + u + '/alive'] = true; up['stats/' + u + '/out'] = 0; }
    });
    rv.groups.forEach(function (g) { if (g.key === key) g.ok = true; });
    if (L.teamMode && L.phase !== 'placement') {
      var st2 = JSON.parse(JSON.stringify(stats));
      Object.keys(up).forEach(function (p) { var m = p.match(/^stats\/([^/]+)\/(\w+)$/); if (m && st2[m[1]]) st2[m[1]][m[2]] = up[p]; });
      rv.teams = standingsNow(st2);
    }
    up['live/rv'] = rv;
    await FB.update(rp(), up);
    if (addToBank && text) {
      var cur = q.alts.slice(); if (cur.indexOf(text) < 0) cur.push(text);
      q.alts = cur;
      if (q.src === 'custom') await FB.set('bank/custom/' + q.key + '/alts', cur.join(', '));
      else {
        var old = (await FB.get('bank/alts/' + q.id)) || '';
        var list = Bank.splitAlts(old); if (list.indexOf(text) < 0) list.push(text);
        await FB.set('bank/alts/' + q.id, list.join(', '));
      }
    }
  },

  /* 패자부활 */
  hostRevive: async function () {
    var up = {};
    plist().forEach(function (p) { if (!p.alive) { up['stats/' + p.pid + '/alive'] = true; up['stats/' + p.pid + '/out'] = 0; } });
    up['live/reviveFx'] = sNow();
    if (R.live.rv) up['live/rv/outNow'] = null;
    await FB.update(rp(), up);
  },

  /* 게임 끝내기 (배치고사면 팀 발표) */
  hostEndGame: async function () {
    var L = R.live, up = {};
    if (L.phase === 'placement') {
      var ids = V.teams.map(function (t) { return t.id; });
      if (!ids.length) { up['live/teams'] = makeTeams(4); ids = Object.keys(up['live/teams']); }
      var res = balance(ids, plist(), 0.01);
      teamUpdates(up, res);
      up['live/status'] = 'teams'; up['live/teamFx'] = sNow(); up['live/qp'] = null; up['live/rv'] = null;
      up['answers'] = null;
      await FB.update(rp(), up);
      return;
    }
    var standings = L.teamMode ? standingsNow() : null;
    up['live/status'] = 'final'; up['live/standings'] = standings; up['live/qp'] = null;
    await FB.update(rp(), up);
    // 결과 기록
    var rows = {}, teams = L.teams || {};
    plist().forEach(function (p) {
      rows[p.pid] = { n: p.n, ok: p.ok || 0, sc: p.sc || 0, alive: !!p.alive, out: p.out || 0, team: L.teamMode && teams[p.t] ? teams[p.t].name : '', hs: p.hs || '' };
    });
    await FB.set('results/' + code + '/' + (L.gameNo || 1), { date: today(), at: FB.ts(), mode: (L.cfg || {}).mode || 'survival', teamMode: !!L.teamMode,
      total: L.played || 0, rows: rows, standings: standings });
  },

  /* 팀 다시 섞기 (실력 균형 유지) */
  hostReshuffle: async function () {
    var ids = V.teams.map(function (t) { return t.id; }), ps = plist(), best = null;
    var cur = {}; ps.forEach(function (p) { cur[p.pid] = p.t; });
    for (var i = 0; i < 80; i++) {
      var r = balance(ids, ps, 2.5);
      var same = ps.every(function (p) { return r.asg[p.pid] === cur[p.pid]; });
      if (same) continue;
      if (!best || r.spread < best.spread) best = r;
    }
    if (!best) best = balance(ids, ps, 2.5);
    var up = {}; teamUpdates(up, best); up['live/teamFx'] = sNow();
    await FB.update(rp(), up);
  },
  hostConfirmTeams: async function () {
    var up = { 'live/status': 'lobby', 'live/phase': 'main', 'live/teamMode': true, 'live/teamJoin': false, 'live/qp': null, 'live/rv': null, 'pick': null };
    await FB.update(rp(), up);
  },
  hostNewGame: async function () {
    var up = { 'live/status': 'lobby', 'live/phase': 'main', 'live/qp': null, 'live/rv': null, 'live/standings': null, 'live/idx': null,
      'live/qids': null, 'live/played': 0, 'answers': null, 'kicked': null };
    plist().forEach(function (p) { up['stats/' + p.pid + '/alive'] = true; up['stats/' + p.pid + '/out'] = 0; });
    await FB.update(rp(), up);
  },
  hostResetHistory: async function () {
    var n = Object.keys(USED).length, up = {};
    up['used/' + code] = null; up['roomMeta/' + code + '/used'] = 0;
    await FB.update('', up);
    return n;
  }
};
function liveStart(phase, gameNo, cfg, ids) {
  return { 'live/status': 'ready', 'live/phase': phase, 'live/gameNo': gameNo, 'live/cfg': cfg, 'live/total': ids.length, 'live/qids': ids,
    'live/idx': -1, 'live/ik': null, 'live/qp': null, 'live/rv': null, 'live/standings': null, 'live/played': 0, 'answers': null, 'pick': null };
}

/* ════════════ 화면 그리기 (원본과 거의 같음) ════════════ */
function players() { return plist(); }
function aliveCount() { return players().filter(function (p) { return p.alive; }).length; }
function teamById(id) { return V.teams.find(function (t) { return t.id === id; }); }
async function kick(pid, n) { if (await AK.confirm(n + ' 학생을 방에서 내보낼까요?\n(새 게임을 시작하면 다시 들어올 수 있어요)')) act('hostKick', pid); }

function render(force) {
  if (!V) return;
  $('tName').textContent = V.name;
  $('tGame').textContent = '· ' + V.gameNo + '번째 게임';
  $('tCode').textContent = '방 코드 ' + V.code;
  $('tPlayers').textContent = '참가 ' + players().length + '명' + (V.teamMode ? ' · 팀전 ' + V.teams.length + '팀' : '') +
    (V.status !== 'lobby' && V.cfg && V.cfg.mode === 'survival' && V.phase !== 'placement' ? ' · 생존 ' + aliveCount() + '명' : '');
  var key = V.status + ':' + V.idx + ':' + V.gameNo + ':' + V.phase;
  if (force || key !== lastKey) {
    var prev = lastKey; lastKey = key;
    ({ lobby: renderLobby, ready: renderReady, question: renderQuestion, reveal: renderReveal, final: renderFinal, teams: renderTeams })[V.status](prev);
  } else updateLive();
}

function chipsHtml(mode) {
  var ps = players();
  if (!ps.length) return '<span class="muted">아직 들어온 학생이 없어요.</span>';
  var subm = {}; V.submitted.forEach(function (p) { subm[p] = 1; });
  var res = (V.rv && V.rv.res) || {};
  var outNow = {}; ((V.rv && V.rv.outNow) || []).forEach(function (p) { outNow[p] = 1; });
  return ps.map(function (p) {
    var cls = 'chip';
    if (!p.alive && V.phase !== 'placement') cls += ' out';
    if (mode === 'q' && subm[p.pid]) cls += ' sub';
    if (mode === 'r' && res[p.pid]) { cls += res[p.pid][0] ? ' ok' : ' no'; if (outNow[p.pid]) cls += ' newout'; }
    var x = mode === 'lobby' ? '<span class="x" onclick="kick(\'' + p.pid + '\',\'' + esc(p.n).replace(/'/g, '') + '\')">✕</span>' : '';
    var sc = ((V.cfg && V.cfg.mode === 'score') || V.phase === 'placement') && mode !== 'lobby' ? ' <small style="opacity:.7">' + (V.phase === 'placement' ? p.pl : p.sc) + '점</small>' : '';
    var tm = V.teamMode && teamById(p.t);
    var tc = tm ? ' style="box-shadow:inset 5px 0 0 ' + tm.color + '"' : '';
    return '<span class="' + cls + '"' + tc + '>' + esc(p.n) + sc + x + '</span>';
  }).join('');
}

/* ── 무대: 참가자를 캐릭터로 (js/avatar.js) ── 버튼으로 예전 이름표(chips)와 바꿀 수 있다 */
function stageOn() { return store('gb_stage') !== false; }
function toggleStage() { store('gb_stage', !stageOn()); $('stageBtn').textContent = stageOn() ? '🏷 이름표로' : '🧑‍🎓 캐릭터로'; render(true); }
function actorSize(n) {
  var w = n <= 8 ? 160 : n <= 14 ? 132 : n <= 20 ? 118 : n <= 30 ? 104 : 86;
  // 📱 휴대폰으로 진행할 때는 한 줄에 3~4명씩 보이게 작게
  if (typeof window !== 'undefined' && window.innerWidth <= 560) w = Math.min(w, n <= 6 ? 104 : n <= 15 ? 88 : 74);
  return w;
}
/** mode: lobby | q(문제 중) | r(정답 공개) — 한 명씩 자세·표정·보드판 정하기 */
function actorOf(p, mode, anim, i) {
  var tm = V.teamMode && teamById(p.t), cap = tm ? tm.color : null;
  var survival = V.cfg && V.cfg.mode === 'survival' && V.phase !== 'placement';
  var o = { g: p.g, cap: cap, pose: 'show', face: 'smile', board: { kind: 'text', text: p.n } }, cls = 'actor', badge = '';
  var outBefore = survival && !p.alive && !(mode === 'r' && V.rv && V.rv.outNow.indexOf(p.pid) >= 0);
  if (mode === 'q') {
    var sub = V.submitted.indexOf(p.pid) >= 0;
    o.board = sub ? { kind: 'mark', text: '✔', color: '#1f8f55' } : { kind: 'mark', text: '?', color: '#9aa3b8' };
    o.face = sub ? 'smile' : 'think';
    if (outBefore) { o.pose = 'out'; o.face = 'sad'; cls += ' out'; }
  } else if (mode === 'r') {
    var r = (V.rv && V.rv.res && V.rv.res[p.pid]) || null;
    if (r) {
      var ok = !!r[0], counted = !!r[2];
      o.board = AV.answerBoard(V.qp.type, r[1], counted ? (ok ? 'ok' : 'no') : '');
      o.face = ok ? 'happy' : 'sad';
      if (!counted || outBefore) { o.pose = 'out'; cls += ' out'; }
      else { cls += ok ? ' ok' : ' no'; badge = '<span class="abadge ' + (ok ? 'ok' : 'no') + '">' + (ok ? '⭕' : '❌') + '</span>'; }
    } else o.board = { kind: 'mark', text: '…', color: '#9aa3b8' };
  } else if (outBefore) { o.pose = 'out'; cls += ' out'; }
  if (anim) cls += ' anim';
  var kick = mode === 'lobby' ? ' onclick="kick(\'' + p.pid + '\',\'' + esc(p.n).replace(/'/g, '') + '\')" title="눌러서 내보내기"' : '';
  return '<div class="' + cls + '" style="--d:' + (i * 45) + 'ms"' + kick + '>' + badge + AV.svg(o) +
    '<div class="anm"' + (cap ? ' style="box-shadow:inset 0 -3px 0 ' + cap + '"' : '') + '>' + esc(p.n) + '</div></div>';
}
function stageHtml(mode, anim) {
  var ps = players();
  if (!ps.length) return '<span class="muted">아직 들어온 학생이 없어요.</span>';
  if (V.teamMode) {   // 팀전이면 팀끼리 모아 앉힌다
    var order = {}; V.teams.forEach(function (t, i) { order[t.id] = i; });
    ps.sort(function (a, b) { return (order[a.t] == null ? 99 : order[a.t]) - (order[b.t] == null ? 99 : order[b.t]) || a.j - b.j; });
  }
  var w = mode === 'lobby' ? Math.min(96, actorSize(ps.length)) : actorSize(ps.length);
  return '<div class="stage" style="--aw:' + w + 'px">' + ps.map(function (p, i) { return actorOf(p, mode, anim, i); }).join('') + '</div>';
}
/** 참가자 칸: 캐릭터 무대 또는 이름표 */
function peopleHtml(mode, anim) { return stageOn() ? stageHtml(mode, anim) : '<div class="chips">' + chipsHtml(mode) + '</div>'; }
/** 우승자 무대: 두 팔 들고 환호 */
function cheerHtml(list, boardOf) {
  return '<div class="stage cheer" style="--aw:' + Math.max(110, Math.min(170, actorSize(list.length) + 20)) + 'px">' + list.map(function (p, i) {
    var tm = V.teamMode && teamById(p.t);
    return '<div class="actor anim" style="--d:' + (i * 90) + 'ms">' + AV.svg({ g: p.g, cap: tm ? tm.color : null, pose: 'cheer', face: 'happy', board: { kind: 'text', text: boardOf(p, i) } }) + '<div class="anm">' + esc(p.n) + '</div></div>';
  }).join('') + '</div>';
}

function updateLive() {
  var c = $('people'); if (c) c.innerHTML = peopleHtml(V.status === 'question' ? 'q' : V.status === 'reveal' ? 'r' : 'lobby', false);
  if (V.status === 'lobby' && $('joinCount')) $('joinCount').textContent = players().length;
  if (V.status === 'lobby') renderTeamPanel();
  if (V.status === 'teams') {
    if (V.teamFx && V.teamFx !== lastTeamFx) { lastTeamFx = V.teamFx; renderTeamCards(true, 0); SFX.fanfare(); FX.confetti(100); }
    else renderTeamCards(false);
  }
  if (V.status === 'question' && $('subCount')) {
    var survival = V.cfg.mode === 'survival' && V.phase !== 'placement';
    var alive = survival ? aliveCount() : players().length;
    var n = V.submitted.filter(function (pid) { return V.players[pid] && (V.players[pid].alive || !survival); }).length;
    $('subCount').innerHTML = '제출 <em>' + n + '</em> / ' + alive + '명';
    // 🙌 답을 낼 수 있는 학생이 모두 냈으면 마감을 기다리지 않고 정답 공개 (설정 '모두 답을 내면 바로 정답 공개', 기본 켬)
    if (V.cfg.allIn !== false && alive > 0 && n >= alive && autoRevealFired !== V.idx && !revealing && sNow() >= V.startAt) {
      autoRevealFired = V.idx;
      $('subCount').innerHTML = '🙌 모두 냈어요! 정답을 공개해요';
      var idx0 = V.idx;
      setTimeout(function () { if (V && V.status === 'question' && V.idx === idx0) reveal(); }, 1200);
    }
  }
  if (V.status === 'reveal') renderRevealDynamic();
}

/* ── 대기실(출제 설정) ── */
function defaultCfg() { return { lessons: [], counts: { 하: 5, 중: 5, 상: 5 }, time: { 하: 20, 중: 30, 상: 40 }, mode: 'survival', order: 'diff', mix: 'even', fillUsed: false, saveAll: true, autoReveal: true, allIn: true }; }
function getCfg() { return Object.assign(defaultCfg(), store('gb_cfg_' + code) || {}); }

function renderLobby() {
  var cfg = getCfg(), url = studentUrl(V.code);
  setTimeout(function () { rulesCard($('rcBox')); }, 0);
  $('stage').innerHTML =
    '<div id="rcBox"></div><div class="grid2 fadein">' +
    '<div class="card">' +
    '<h3>① 출제 범위 <span class="muted" style="font-size:14px" id="usedInfo"></span></h3>' +
    '<div class="row" style="margin:0 0 6px"><button class="btn ghost" style="padding:6px 12px;font-size:14px" onclick="selAll(true)">전체 선택</button><button class="btn ghost" style="padding:6px 12px;font-size:14px" onclick="selAll(false)">전체 해제</button>' +
    '<button class="btn ghost" style="padding:6px 12px;font-size:14px;margin-left:auto" onclick="resetHistory()">이 방 출제기록 초기화</button></div>' +
    '<div class="qchips" id="qchips"></div>' +
    '<div class="scope" id="scope"><p class="muted">범위 불러오는 중…</p></div>' +
    '<h3 style="margin-top:16px">② 난이도별 문제 수</h3>' +
    '<div class="row">' + ['하', '중', '상'].map(function (d) {
      return '<div class="cnt"><span class="diff d' + d + '">' + d + '</span><input type="number" min="0" max="50" id="cnt' + d + '" value="' + cfg.counts[d] + '" oninput="saveCfg()"><small id="av' + d + '">/ -</small></div>';
    }).join('') + '<span class="stat" id="totalQ"></span></div>' +
    '<h3 style="margin-top:8px">③ 진행 방식</h3>' +
    '<div class="row">' +
    '<select id="mode" onchange="saveCfg()"><option value="survival">탈락제 (틀리면 탈락, 골든벨!)</option><option value="score">점수제 (탈락 없이 끝까지)</option></select>' +
    '<select id="order" onchange="saveCfg()"><option value="diff">쉬운 문제부터 (하→중→상)</option><option value="random">무작위 순서</option></select>' +
    '<select id="mix" onchange="saveCfg()"><option value="even">과목·단원 골고루 (과목마다 같은 수)</option><option value="pool">범위 전체에서 무작위</option></select>' +
    '</div>' +
    '<div class="mixinfo" id="mixInfo"></div>' +
    '<div class="row"><span class="muted">제한시간(초)</span>' + ['하', '중', '상'].map(function (d) {
      return '<div class="cnt"><span class="diff d' + d + '">' + d + '</span><input type="number" min="5" max="180" id="tm' + d + '" value="' + cfg.time[d] + '" oninput="saveCfg()"></div>';
    }).join('') + '</div>' +
    '<div class="row" style="flex-direction:column;align-items:flex-start;gap:6px">' +
    '<label class="opt"><input type="checkbox" id="saveAll" onchange="saveCfg()"' + (cfg.saveAll ? ' checked' : '') + '> 모두 틀리면 아무도 탈락하지 않기</label>' +
    '<label class="opt"><input type="checkbox" id="autoReveal" onchange="saveCfg()"' + (cfg.autoReveal ? ' checked' : '') + '> 시간이 끝나면 정답 자동 공개</label>' +
    '<label class="opt"><input type="checkbox" id="allIn" onchange="saveCfg()"' + (cfg.allIn !== false ? ' checked' : '') + '> 모두 답을 내면 바로 정답 공개</label>' +
    '<label class="opt"><input type="checkbox" id="fillUsed" onchange="saveCfg()"' + (cfg.fillUsed ? ' checked' : '') + '> 새 문제가 모자라면 이미 낸 문제로 채우기</label>' +
    '</div>' +
    '</div>' +
    '<div class="card" style="text-align:center">' +
    '<div class="muted" style="font-size:20px">학생 입장 코드</div>' +
    '<div class="bigcode pop">' + V.code + '</div>' +
    '<div class="row" style="justify-content:center;gap:20px"><div class="qr" id="qr"></div><div style="text-align:left;max-width:300px"><div class="muted">아이패드로 QR을 찍거나<br>아래 주소로 들어와요</div><div style="word-break:break-all;font-size:13px;margin-top:6px">' + esc(url) + '</div></div></div>' +
    '<h3 style="margin-top:14px">참가자 <span id="joinCount" style="color:var(--gold)">' + players().length + '</span>명</h3>' +
    '<div id="teamPanel"></div><div id="mklPanel"></div>' +
    '<div class="actions" style="justify-content:center"><button class="btn gold" id="startBtn" style="font-size:26px;padding:18px 40px" onclick="startGame()">🔔 골든벨 시작</button></div>' +
    '</div>' +
    '</div>';
  $('mode').value = cfg.mode; $('order').value = cfg.order; $('mix').value = cfg.mix || 'even';
  renderTeamPanel();
  if (window.QRCode) { try { new QRCode($('qr'), { text: url, width: 170, height: 170, correctLevel: QRCode.CorrectLevel.M }); } catch (e) {} }
  loadScope();
}

function grpLabel(g) { return g.subj + (g.cat ? ' · ' + g.cat : ''); }
function q_(sel, val) { return document.querySelectorAll('[' + sel + '="' + CSS.escape(val) + '"]'); }
function loadScope() {
  scope = { tree: Bank.tree(USED), bankTotal: Bank.all().filter(function (q) { return q.use; }).length, usedTotal: Object.keys(USED).length };
  var cfg = getCfg();
  var sel = {}; (cfg.lessons || []).forEach(function (k) { sel[k] = 1; });
  var allKeys = []; scope.tree.forEach(function (g) { g.subs.forEach(function (s) { s.lessons.forEach(function (l) { allKeys.push(l.key); }); }); });
  var first = !allKeys.some(function (k) { return sel[k]; });
  if (!$('scope')) return;
  $('usedInfo').textContent = '(전체 ' + scope.bankTotal + '문제 · 이 방에서 이미 낸 문제 ' + scope.usedTotal + '개는 빠져요)';
  var opened = store('gb_open') || {};
  $('scope').innerHTML = scope.tree.length ? scope.tree.map(function (g, gi) {
    var isHist = g.subj === '사회' && g.cat === '역사퀴즈';     // 원래 역사 문제만 소단원 이름(SUBNAME)을 붙인다
    var gkeys = [], tot = 0;
    g.subs.forEach(function (s) { s.lessons.forEach(function (l) { gkeys.push(l.key); tot += l.all.하 + l.all.중 + l.all.상; }); });
    var anyOn = first ? gi === 0 : gkeys.some(function (k) { return sel[k]; });
    // 과목이 많아지면 길어지므로 과목(묶음)마다 접는다. 고른 게 있거나 펼쳐 둔 과목만 열어 둔다
    var open = anyOn || opened[g.gkey];
    return '<details class="sgrp" data-g="' + esc(g.gkey) + '"' + (open ? ' open' : '') + ' ontoggle="foldGrp(this)"><summary class="grphead"><span class="fold">▶</span><label onclick="event.stopPropagation()"><input type="checkbox" data-grp="' + esc(g.gkey) + '" onchange="selGrp(this)"> 📚 ' + esc(grpLabel(g)) + '</label><span class="cntall">' + tot + '문제</span></summary>' +
      g.subs.map(function (s) {
        return '<div class="subhead"><label><input type="checkbox" data-sub="' + esc(s.skey) + '" data-grp2="' + esc(g.gkey) + '" onchange="selSub(this)"> ' + esc(s.sub) + ' ' + esc(isHist ? (SUBNAME[s.sub] || '') : '') + '</label></div>' +
          s.lessons.map(function (l) {
            var a = l.avail, t = l.all, on = first ? gi === 0 : sel[l.key];
            return '<label class="les"><input type="checkbox" data-les="' + esc(l.key) + '" data-sub2="' + esc(s.skey) + '" data-grp3="' + esc(g.gkey) + '"' + (on ? ' checked' : '') + ' onchange="saveCfg()"> ' + esc(l.les) +
              '<small>남은 문제 하' + a.하 + ' · 중' + a.중 + ' · 상' + a.상 + (a.하 + a.중 + a.상 < t.하 + t.중 + t.상 ? ' <span style="opacity:.6">(전체 ' + (t.하 + t.중 + t.상) + ')</span>' : '') + '</small></label>';
          }).join('');
      }).join('') + '</details>';
  }).join('') : '<p class="muted">문제은행이 비어 있어요. 위의 [📚 문제은행]에서 엑셀로 올려 주세요.</p>';
  saveCfg();
}
/** 과목 빠르게 고르기 칩: 그 과목의 차시를 모두 켜거나 끈다 (과목이 접혀 있어도 한 번에) */
function renderQchips() {
  var box = $('qchips'); if (!box || !scope) return;
  if (scope.tree.length < 2) { box.innerHTML = ''; return; }
  box.innerHTML = '<span class="muted">과목 빠르게 고르기</span>' + scope.tree.map(function (g) {
    var kids = q_('data-grp3', g.gkey), on = Array.from(kids).filter(function (c) { return c.checked; }).length;
    var cls = on === 0 ? '' : on === kids.length ? ' on' : ' part';
    return '<button class="qchip' + cls + '" data-g="' + esc(g.gkey) + '" onclick="toggleSubj(this.dataset.g)">' + esc(grpLabel(g)) + '</button>';
  }).join('');
}
function toggleSubj(gkey) {
  var kids = Array.from(q_('data-grp3', gkey)), allOn = kids.every(function (c) { return c.checked; });
  kids.forEach(function (c) { c.checked = !allOn; });
  var d = document.querySelector('details.sgrp[data-g="' + CSS.escape(gkey) + '"]'); if (d && !allOn) d.open = true;
  saveCfg();
}
/** 과목별로 몇 문제씩 나갈지 미리 보여 주기 (실제 출제와 같은 방법으로 한 번 뽑아 본다) */
function renderMixInfo(cfg) {
  var el = $('mixInfo'); if (!el) return;
  var pk = Bank.pick(cfg, USED), subs = Object.keys(pk.bySubj);
  if (!subs.length) { el.textContent = ''; return; }
  el.innerHTML = '출제 예정 <b>' + pk.ids.length + '</b>문제: ' + subs.map(function (k) { return '<span class="mixs">' + esc(k) + ' ' + pk.bySubj[k] + '</span>'; }).join(' ') +
    (pk.notes.length ? '<div class="note">' + esc(pk.notes.join(' ')) + '</div>' : '');
}
function foldGrp(el) { var o = store('gb_open') || {}; o[el.dataset.g] = el.open; store('gb_open', o); }
function selAll(on) { document.querySelectorAll('[data-les]').forEach(function (c) { c.checked = on; }); saveCfg(); }
function selGrp(el) { q_('data-grp3', el.dataset.grp).forEach(function (c) { c.checked = el.checked; }); saveCfg(); }
function selSub(el) { q_('data-sub2', el.dataset.sub).forEach(function (c) { c.checked = el.checked; }); saveCfg(); }
function syncHeads() {
  var upd = function (head, kids) { var on = Array.from(kids).filter(function (x) { return x.checked; }).length; head.checked = kids.length > 0 && on === kids.length; head.indeterminate = on > 0 && on < kids.length; };
  document.querySelectorAll('[data-sub]').forEach(function (sb) { upd(sb, q_('data-sub2', sb.dataset.sub)); });
  document.querySelectorAll('[data-grp]').forEach(function (gb) { upd(gb, q_('data-grp3', gb.dataset.grp)); });
  renderQchips();
}
function saveCfg() {
  if (!$('cnt하')) return;
  var num = function (id, dflt) { var v = parseInt($(id).value, 10); return isNaN(v) ? dflt : v; };
  var cfg = {
    lessons: Array.from(document.querySelectorAll('[data-les]:checked')).map(function (c) { return c.dataset.les; }),
    counts: { 하: Math.max(0, num('cnt하', 0)), 중: Math.max(0, num('cnt중', 0)), 상: Math.max(0, num('cnt상', 0)) },
    time: { 하: num('tm하', 20), 중: num('tm중', 30), 상: num('tm상', 40) },
    mode: $('mode').value, order: $('order').value, mix: $('mix').value,
    saveAll: $('saveAll').checked, autoReveal: $('autoReveal').checked, allIn: $('allIn').checked, fillUsed: $('fillUsed').checked
  };
  if (scope) {
    var av = { 하: 0, 중: 0, 상: 0 }, sel = {}; cfg.lessons.forEach(function (k) { sel[k] = 1; });
    scope.tree.forEach(function (g) { g.subs.forEach(function (s) { s.lessons.forEach(function (l) { if (sel[l.key]) ['하', '중', '상'].forEach(function (d) { av[d] += l.avail[d]; }); }); }); });
    ['하', '중', '상'].forEach(function (d) { var el = $('av' + d); el.textContent = '/ 가능 ' + av[d]; el.style.color = cfg.counts[d] > av[d] ? 'var(--bad)' : ''; });
    syncHeads();
    renderMixInfo(cfg);
  }
  $('totalQ').innerHTML = '총 <em style="color:var(--gold)">' + (cfg.counts.하 + cfg.counts.중 + cfg.counts.상) + '</em>문제';
  store('gb_cfg_' + code, cfg);
}
async function resetHistory() {
  if (!await AK.confirm('이 방에서 이미 낸 문제 기록을 지울까요?\n지우면 예전에 나온 문제도 다시 나올 수 있어요.')) return;
  var n = await act('hostResetHistory');
  if (n != null) { toast('출제기록 ' + n + '건을 지웠어요.'); USED = {}; loadScope(); }
}

/* ── 팀 설정 ── */
function teamOpts() { var o = store('gb_team_' + code) || {}; return { count: o.count || 4, pl: o.pl || 9 }; }
function saveTeamOpts() { var o = teamOpts(); if ($('teamCnt')) o.count = +$('teamCnt').value; if ($('plCnt')) o.pl = +$('plCnt').value || 9; store('gb_team_' + code, o); }
function renderTeamPanel() {
  renderMklPanel();
  var box = $('teamPanel'); if (!box) return;
  var keepPl = $('plCnt') ? $('plCnt').value : null;
  var o = teamOpts(), tm = V.teamMode;
  var h = '<div class="teambox"><div class="row" style="margin:0;justify-content:space-between">' +
    '<div class="seg"><button class="' + (tm ? '' : 'on') + '" onclick="setTeamMode(false)">👤 개인전</button><button class="' + (tm ? 'on' : '') + '" onclick="setTeamMode(true)">👥 팀전</button></div>';
  if (tm) h += '<span>팀 수 <select id="teamCnt" onchange="saveTeamOpts();setTeamMode(true)">' + [2, 3, 4, 5, 6, 7, 8].map(function (n) { return '<option' + (n === V.teams.length ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></span>';
  h += '</div>';
  if (!tm) {
    h += '<div id="people" class="lobbypeople">' + peopleHtml('lobby', false) + '</div>' + (stageOn() ? '<div class="muted" style="font-size:13px;text-align:center">캐릭터를 누르면 내보낼 수 있어요</div>' : '') + '</div>';
    box.innerHTML = h;
    $('mode').disabled = false;
    $('startBtn').textContent = '🔔 골든벨 시작';
    return;
  }
  var assigned = players().some(function (p) { return teamById(p.t); });
  h += '<div class="row" style="margin:12px 0 0">' +
    '<button class="btn tog' + (V.teamJoin ? ' on' : '') + '" onclick="toggleJoin()">🙋 학생이 팀 골라 입장 ' + (V.teamJoin ? 'ON' : 'OFF') + '</button>' +
    '<span style="margin-left:auto" class="cnt">📝 배치고사 <input type="number" id="plCnt" min="3" max="30" value="' + (keepPl || o.pl) + '" onchange="saveTeamOpts()"> 문항</span>' +
    '<button class="btn gold tog" onclick="startPlacement()">배치고사 → 자동 편성 ▶</button></div>' +
    '<div class="muted" style="font-size:13px;margin-top:6px">배치고사는 왼쪽에서 고른 범위 안에서 하·중·상을 골고루 내요. 탈락 없이 점수만 보고, 끝나면 실력이 고르게 팀을 나눠요. 리더는 팀 안의 배치고사 1등!</div>';
  var un = players().filter(function (p) { return !teamById(p.t); });
  h += '<div class="tgrid">' + V.teams.map(function (t) {
    var ms = players().filter(function (p) { return p.t === t.id; });
    return '<div class="tcol" style="--tc:' + t.color + '"><div class="th" onclick="renameTeam(\'' + t.id + '\')" title="눌러서 팀 이름 바꾸기"><span style="color:' + t.color + '">●</span>' + esc(t.name) + '<small>' + ms.length + '명</small></div>' +
      '<div class="mm">' + ms.map(function (p) { return '<span class="mchip' + (t.leader === p.pid ? ' lead' : '') + '" onclick="pmenu(event,\'' + p.pid + '\')">' + (t.leader === p.pid ? '👑 ' : '') + esc(p.n) + '</span>'; }).join('') + '</div></div>';
  }).join('') +
    (un.length ? '<div class="tcol" style="--tc:#666"><div class="th">⏳ 팀 없음<small>' + un.length + '명</small></div><div class="mm">' + un.map(function (p) { return '<span class="mchip" onclick="pmenu(event,\'' + p.pid + '\')">' + esc(p.n) + '</span>'; }).join('') + '</div></div>' : '') +
    '</div></div>';
  box.innerHTML = h;
  $('mode').disabled = true;
  $('startBtn').textContent = assigned ? '👥 팀전 골든벨 시작' : '👥 팀전 시작 (팀 없는 학생은 자동 배정)';
}
async function setTeamMode(on) {
  var o = teamOpts(), n = $('teamCnt') ? +$('teamCnt').value : o.count;
  await act('hostSetTeams', on, n, on ? V.teamJoin : false);
}
async function toggleJoin() { await act('hostSetTeams', true, V.teams.length || teamOpts().count, !V.teamJoin); }
async function renameTeam(tid) {
  var t = teamById(tid), nm = await AK.prompt('팀 이름 (12자까지)', t ? t.name : '');
  if (nm && nm.trim()) await act('hostRenameTeam', tid, nm.trim());
}
function pmenu(ev, pid) {
  closePmenu();
  var p = V.players[pid]; if (!p) return;
  var m = document.createElement('div'); m.className = 'pmenu'; m.id = 'pmenu';
  var h = '<div class="muted" style="padding:4px 10px;font-size:13px">' + esc(p.n) + '</div>';
  var cur = teamById(p.t);
  if (cur) h += '<button onclick="closePmenu();act(\'hostSetLeader\',\'' + pid + '\')">👑 리더로 정하기</button>';
  V.teams.forEach(function (t) { if (t.id !== p.t) h += '<button onclick="closePmenu();act(\'hostMovePlayer\',\'' + pid + '\',\'' + t.id + '\')"><span style="color:' + t.color + '">●</span> ' + esc(t.name) + '(으)로 이동</button>'; });
  if (cur) h += '<button onclick="closePmenu();act(\'hostMovePlayer\',\'' + pid + '\',\'\')">⏳ 팀에서 빼기</button>';
  h += '<button onclick="closePmenu();kick(\'' + pid + '\',\'' + esc(p.n).replace(/'/g, '') + '\')" style="color:var(--bad)">✕ 방에서 내보내기</button>';
  m.innerHTML = h; document.body.appendChild(m);
  var r = ev.target.getBoundingClientRect();
  m.style.left = Math.min(innerWidth - 200, r.left) + 'px'; m.style.top = Math.max(10, Math.min(innerHeight - m.offsetHeight - 10, r.bottom + 6)) + 'px';
  setTimeout(function () { document.addEventListener('click', closePmenu, { once: true }); }, 0);
}
function closePmenu() { var m = $('pmenu'); if (m) m.remove(); }
async function startPlacement() {
  SFX.unlock(); saveCfg(); saveTeamOpts();
  var cfg = getCfg();
  if (!cfg.lessons.length) { toast('출제 범위를 하나 이상 골라 주세요.'); return; }
  if (players().length < 2) { toast('학생이 2명 이상 들어와야 팀을 나눌 수 있어요.'); return; }
  var n = V.teams.length || teamOpts().count;
  if (players().length < n) { toast('학생 수(' + players().length + '명)가 팀 수(' + n + '팀)보다 적어요. 팀 수를 줄여 주세요.'); return; }
  if (!await AK.confirm('배치고사 ' + teamOpts().pl + '문항을 보고 ' + n + '팀으로 자동 편성할까요?\n(지금 팀 배정은 새로 짜여요)')) return;
  await act('hostStartPlacement', { lessons: cfg.lessons, count: teamOpts().pl, teamCount: n, time: cfg.time, autoReveal: cfg.autoReveal, allIn: cfg.allIn !== false, mix: cfg.mix });
}

/* ── 팀 발표 ── */
function plAvg(tid) { var ms = players().filter(function (p) { return p.t === tid; }); return ms.length ? ms.reduce(function (a, p) { return a + (p.pl || 0); }, 0) / ms.length : 0; }
function renderTeams(prev) {
  lastTeamFx = V.teamFx || 0;
  $('stage').innerHTML = '<div class="center fadein" style="min-height:80vh;gap:14px">' +
    '<h1 class="title glow" style="font-size:clamp(40px,5vw,72px)">👥 팀 발표!</h1>' +
    '<p class="subtitle">배치고사 실력에 맞춰 팀을 고르게 나눴어요' + (V.teamSpread != null ? ' · 팀 평균 차이 ' + V.teamSpread + '점' : '') + '</p>' +
    '<div id="tcards" class="tcards"></div>' +
    '<p class="muted" id="nameWait"></p>' +
    '<div class="actions" style="justify-content:center"><button class="btn" onclick="reshuffle()">🔀 다시 섞기</button><button class="btn gold" style="font-size:22px" onclick="act(\'hostConfirmTeams\')">✅ 이 팀으로 확정 → 본게임 설정</button></div></div>';
  var anim = !!prev;
  renderTeamCards(true);
  if (anim) { SFX.drumroll(1.2); setTimeout(function () { SFX.fanfare(); FX.confetti(160); }, 1300 + V.teams.length * 180); }
}
function renderTeamCards(anim, delay) {
  var d0 = delay == null ? 1.2 : delay, box = $('tcards'); if (!box) return;
  box.innerHTML = V.teams.map(function (t, i) {
    var ms = players().filter(function (p) { return p.t === t.id; }), ld = V.players[t.leader];
    return '<div class="tcard' + (anim ? ' pop' : '') + '" style="--tc:' + t.color + (anim ? ';animation-delay:' + (d0 + i * 0.18) + 's' : '') + '">' +
      (t.named ? '<div class="nm">' + esc(t.name) + '</div>' : '<div class="nm wait">' + esc(t.name) + ' · ✏️ 리더가 이름 정하는 중…</div>') +
      '<div class="ld">👑 리더 <b>' + (ld ? esc(ld.n) : '-') + '</b> <span class="muted" style="font-size:14px">· ' + ms.length + '명 · 배치고사 평균 ' + plAvg(t.id).toFixed(1) + '점</span></div>' +
      '<div class="mem">' + ms.map(function (p) { return '<span>' + esc(p.n) + '</span>'; }).join('') + '</div></div>';
  }).join('');
  var left = V.teams.filter(function (t) { return !t.named; }).length;
  if ($('nameWait')) $('nameWait').textContent = left ? '리더 아이패드에 팀 이름 입력창이 떴어요. (' + left + '팀 남음) 팀 이름을 눌러 선생님이 바꿀 수도 있어요.' : '모든 팀이 이름을 정했어요! 🎉';
  box.querySelectorAll('.tcard .nm').forEach(function (el, i) { el.style.cursor = 'pointer'; el.onclick = function () { renameTeam(V.teams[i].id); }; });
}
async function reshuffle() { await act('hostReshuffle'); SFX.revive(); toast('실력 균형은 유지하면서 다시 섞었어요.'); }

async function startGame() {
  SFX.unlock(); saveCfg();
  var cfg = getCfg();
  if (!cfg.lessons.length) { toast('출제 범위를 하나 이상 골라 주세요.'); return; }
  if (cfg.counts.하 + cfg.counts.중 + cfg.counts.상 < 1) { toast('문제 수를 정해 주세요.'); return; }
  if (!players().length && !await AK.confirm('아직 참가한 학생이 없어요. 그래도 시작할까요?')) return;
  await act('hostStartGame', cfg);
}

/* ── 시작 화면 ── */
function renderReady() {
  var pl = V.phase === 'placement';
  $('stage').innerHTML =
    '<div class="center fadein" style="min-height:78vh">' +
    '<div class="pop">' + bellSVG(220) + '</div>' +
    (pl
      ? '<h1 class="title glow">📝 배치고사</h1>' +
      '<p class="subtitle" style="font-size:26px">참가 <b style="color:var(--gold)">' + players().length + '</b>명 · 문제 <b style="color:var(--gold)">' + V.total + '</b>개 · 탈락 없음</p>' +
      '<p class="subtitle">지금 실력을 확인해서 실력이 고르게 ' + V.teams.length + '팀으로 나눠요. 최선을 다해 풀어 봐요!</p>'
      : '<h1 class="title glow">' + (V.teamMode ? '👥 팀전 골든벨' : '도전! 골든벨') + '</h1>' +
      '<p class="subtitle" style="font-size:26px">참가 <b style="color:var(--gold)">' + players().length + '</b>명 · 문제 <b style="color:var(--gold)">' + V.total + '</b>개 · ' + (V.teamMode ? V.teams.length + '팀 대결' : (V.cfg.mode === 'score' ? '점수제' : '탈락제')) + '</p>' +
      '<p class="subtitle">' + (V.teamMode ? '모두 각자 답을 내요. 하 1점·중 2점·상 3점, 팀원 평균 점수가 높은 팀이 우승!' : (V.cfg.mode === 'score' ? '맞힌 문제마다 하 1점, 중 2점, 상 3점!' : '틀리면 탈락! 마지막 문제까지 살아남아 골든벨을 울려라!')) + '</p>') +
    '<button class="btn gold" style="font-size:30px;padding:20px 50px" onclick="act(\'hostNext\')">첫 문제 시작 ▶</button>' +
    '<button class="btn ghost" onclick="act(\'hostNewGame\')">↩ 설정으로 돌아가기</button>' +
    '</div>';
  SFX.fanfare(); setTimeout(function () { FX.confetti(140); }, 400);
}

/* ── 문제 ── */
function qHeadHtml(qp) {
  return '<div class="qhead">' + (V.phase === 'placement' ? '<span class="phasebadge">📝 배치고사</span>' : '') + '<span class="no">문제 ' + qp.no + ' <span class="muted" style="font-size:22px">/ ' + qp.total + '</span></span>' +
    '<span class="diff d' + qp.diff + '">' + qp.diff + '</span><span>' + esc(qp.type) + '</span>' +
    '<span style="margin-left:auto;font-size:16px">' + (qp.subj ? esc(qp.subj + (qp.cat ? ' · ' + qp.cat : '')) + ' · ' : '') + esc(qp.sub) + ' ' + esc(qp.les) + (qp.page ? ' · ' + esc(qp.page) : '') + '</span></div>';
}
function imgHtml(qp) { return qp.img ? '<img class="qimg" src="' + esc(qp.img) + '" alt="문제 그림" referrerpolicy="no-referrer">' : ''; }
function bodyHtml(qp, right) {
  if (qp.type === '객관식') return '<div class="choices">' + arr(qp.ch).map(function (c, i) { return c ? '<div class="choice' + (right === String(i + 1) ? ' right' : '') + '"><b>' + MARKS[i] + '</b>' + esc(c) + '</div>' : ''; }).join('') + '</div>';
  if (qp.type === 'OX') return '<div class="ox"><div class="o' + (right ? (right === 'O' ? ' right' : ' dim') : '') + '">O</div><div class="xx' + (right ? (right === 'X' ? ' right' : ' dim') : '') + '">X</div></div>';
  return right ? '' : '<div class="hint">✍️ 정답을 써서 제출하세요</div>';
}
function renderQuestion() {
  var qp = V.qp;
  autoRevealFired = -1; lastTickSec = -1; cdShown = -1;
  $('stage').innerHTML =
    '<div class="fadein">' + qHeadHtml(qp) +
    '<div class="qbox"><div><div class="qtext">' + esc(qp.q) + '</div>' + imgHtml(qp) + bodyHtml(qp) + '</div>' +
    '<div class="timer" id="timer"><svg width="220" height="220" viewBox="0 0 220 220"><circle cx="110" cy="110" r="96" stroke="rgba(255,255,255,.12)" stroke-width="16" fill="none"/>' +
    '<circle id="ring" cx="110" cy="110" r="96" stroke="var(--gold)" stroke-width="16" fill="none" stroke-linecap="round" stroke-dasharray="603" stroke-dashoffset="0"/></svg><div class="num" id="tnum">' + qp.sec + '</div></div></div>' +
    '<div class="bar"><span class="stat" id="subCount"></span></div><div id="people">' + peopleHtml('q', false) + '</div>' +
    '<div class="actions"><button class="btn" onclick="endGame()">게임 끝내기</button><button class="btn gold" onclick="reveal()">정답 공개 ▶</button></div>' +
    '</div>';
  updateLive();
}
function frame() {
  raf = requestAnimationFrame(frame);
  if (!V || V.status !== 'question' || !$('tnum')) { $('cdown').classList.add('hidden'); return; }
  var t = sNow();
  if (t < V.startAt) {
    var n = Math.ceil((V.startAt - t) / 1000);
    $('cdown').classList.remove('hidden');
    if (cdShown !== n) { cdShown = n; $('cdnum').textContent = n; $('cdnum').style.animation = 'none'; void $('cdnum').offsetWidth; $('cdnum').style.animation = ''; SFX.beep(); }
    return;
  }
  if (cdShown !== 0) { cdShown = 0; $('cdown').classList.add('hidden'); SFX.go(); }
  var total = V.qp.sec * 1000, rem = Math.max(0, V.deadline - t), sec = Math.ceil(rem / 1000);
  $('tnum').textContent = sec;
  $('ring').style.strokeDashoffset = String(603 * (1 - rem / total));
  $('ring').style.stroke = sec <= 5 ? 'var(--bad)' : 'var(--gold)';
  $('timer').classList.toggle('warn', sec <= 5);
  if (sec !== lastTickSec) { lastTickSec = sec; if (sec <= 5 && sec > 0) SFX.tick(); if (sec === 0) SFX.timeup(); }
  // 학생 답은 마감 1.5초 뒤까지 받으므로 1.7초 뒤에 자동 공개
  if (rem <= 0 && V.cfg.autoReveal && autoRevealFired !== V.idx && t > V.deadline + 1700) { autoRevealFired = V.idx; reveal(); }
}
async function endGame() {
  if (!await AK.confirm(V.phase === 'placement' ? '배치고사를 여기서 끝내고 팀을 발표할까요?' : '게임을 여기서 끝내고 결과를 볼까요?')) return;
  act('hostEndGame');
}

/* ── 정답 공개 ── */
async function reveal() {
  if (revealing) return; revealing = true;
  var ov = document.createElement('div'); ov.className = 'overlay'; ov.innerHTML = '<div class="t pop">정답은…?</div>'; document.body.appendChild(ov);
  SFX.drumroll(1.4);
  var p = act('hostReveal');
  await new Promise(function (r) { setTimeout(r, 1500); });
  await p;
  ov.remove(); revealing = false;
  if (V && V.status === 'reveal') revealFx();
}
function renderReveal(prev) {
  var qp = V.qp, rv = V.rv; if (!rv) return;
  var right = qp.type === '객관식' ? String(MARKS.indexOf(rv.answer.charAt(0)) + 1) : (qp.type === 'OX' ? rv.answer : '');
  var last = V.idx + 1 >= V.total;
  $('stage').innerHTML =
    '<div class="fadein">' + qHeadHtml(qp) +
    '<div class="qtext" style="font-size:clamp(24px,2.4vw,38px);margin-top:12px">' + esc(qp.q) + '</div>' + '<div class="reveal">' + imgHtml(qp) + '</div>' +
    (stageOn() ? '<div id="people" class="revealstage">' + peopleHtml('r', true) + '</div>' : bodyHtml(qp, right || '-')) +
    '<div class="grid2" style="margin-top:6px">' +
    '<div><div class="anscard flip"><div class="lbl">정답</div><div class="ans">' + esc(rv.answer) + '</div>' + (arr(rv.alts).length ? '<div class="alts">함께 인정: ' + esc(arr(rv.alts).join(', ')) + '</div>' : '') + '</div>' +
    (rv.exp ? '<div class="exp fadein" style="animation-delay:.5s"><b>해설</b> ' + esc(rv.exp) + '</div>' : '') + '</div>' +
    '<div><div id="rvStat"></div><div id="rvTeams"></div><div id="rvGroups" style="margin-top:10px"></div></div>' +
    '</div>' +
    (stageOn() ? '' : '<div class="bar"><div id="people" style="flex:1">' + peopleHtml('r', false) + '</div></div>') +
    '<div class="actions">' +
    (V.cfg.mode === 'survival' && V.phase !== 'placement' ? '<button class="btn" onclick="revive()">💫 패자부활</button>' : '') +
    '<button class="btn" onclick="endGame()">' + (V.phase === 'placement' ? '여기까지 보고 팀 발표' : '게임 끝내기') + '</button>' +
    '<button class="btn gold" onclick="act(\'hostNext\')">' + (last ? (V.phase === 'placement' ? '👥 팀 발표' : '🏆 최종 결과') : '다음 문제 ▶') + '</button>' +
    '</div>' +
    '</div>';
  renderRevealDynamic(true);
  if (prev && prev.indexOf('question') === 0 && !revealing) revealFx();
}
function revealFx() {
  if (!V || !V.rv) return;
  if (V.rv.correct > 0) { SFX.correct(); FX.burst(innerWidth * 0.3, innerHeight * 0.55, 120); } else SFX.wrong();
}
function teamBarsHtml(list, big) {
  var max = Math.max.apply(null, [1].concat(list.map(function (t) { return t.avg; })));
  return '<div class="tbars">' + list.map(function (t) {
    return '<div class="tbar2"' + (big ? ' style="font-size:22px;grid-template-columns:40px 200px 1fr 170px"' : '') + '><span class="rk">' + tRank(list, t) + '</span><span class="nm" style="color:' + t.color + '">' + esc(t.name) + '</span>' +
      '<span class="bg"><i data-w="' + (100 * t.avg / max) + '" style="background:' + t.color + '"></i></span><span class="v">' + t.avg + '점' + (big ? ' <small class="muted">(합 ' + t.sum + ')</small>' : '') + '</span></div>';
  }).join('') + '</div>';
}
function growBars(root) { setTimeout(function () { (root || document).querySelectorAll('.tbar2 .bg i').forEach(function (i) { i.style.width = i.dataset.w + '%'; }); }, 60); }
function renderRevealDynamic(first) {
  var rv = V.rv; if (!rv || !$('rvStat')) return;
  if ($('rvTeams')) {
    if (rv.teams && rv.teams.length) {
      $('rvTeams').innerHTML = '<div class="muted" style="margin-top:10px">팀 점수 (팀원 평균)</div>' + teamBarsHtml(rv.teams);
      if (first) growBars($('rvTeams')); else $('rvTeams').querySelectorAll('.tbar2 .bg i').forEach(function (i) { i.style.transition = 'none'; i.style.width = i.dataset.w + '%'; });
    } else $('rvTeams').innerHTML = '';
  }
  var banner = '';
  if (V.cfg.mode === 'survival' && V.phase !== 'placement') {
    if (rv.allWrongSaved) banner = '<div class="banner gold">😮 모두 틀려서 이번엔 아무도 탈락하지 않아요!</div>';
    else if (rv.outNow.length) banner = '<div class="banner bad">탈락 ' + rv.outNow.length + '명 · 생존 ' + aliveCount() + '명</div>';
    else banner = '<div class="banner ok">👏 전원 생존! 생존 ' + aliveCount() + '명</div>';
  }
  $('rvStat').innerHTML = '<div class="row"><span class="stat">⭕ 맞힘 <em>' + rv.correct + '</em></span><span class="stat">❌ 틀림 <em>' + rv.wrong + '</em></span></div>' + banner;
  var qp = V.qp, gs = rv.groups || [];
  if (!gs.length) { $('rvGroups').innerHTML = ''; return; }
  var keepAdd = $('addBank') ? $('addBank').checked : true;
  $('rvGroups').innerHTML = '<div class="muted" style="margin-bottom:6px">학생들이 쓴 답' + (qp.type === '단답' ? ' — 맞는 답인데 틀렸다고 나오면 [정답 인정]' : '') + '</div>' +
    (qp.type === '단답' ? '<label class="opt" style="margin-bottom:6px"><input type="checkbox" id="addBank"' + (keepAdd ? ' checked' : '') + '> 인정한 답은 다음부터도 정답 처리 (문제은행에 저장)</label>' : '') +
    '<div class="groups">' + gs.map(function (g, i) {
      return '<div class="grp' + (g.ok ? ' ok' : '') + '"><span>' + (g.ok ? '✅' : '❌') + '</span><b>' + esc(g.text) + '</b><span class="c">' + g.count + '명</span>' +
        (qp.type === '단답' && !g.ok && g.key !== '(미제출)' ? '<button class="btn" onclick="acceptAns(' + i + ')">정답 인정</button>' : '') + '</div>';
    }).join('') + '</div>';
}
async function acceptAns(i) {
  var g = (V.rv.groups || [])[i]; if (!g) return;
  var add = $('addBank') ? $('addBank').checked : false;
  await act('hostAccept', g.key, add);
  SFX.revive(); toast('정답으로 인정했어요.' + (V.cfg.mode === 'survival' ? ' 해당 학생들이 살아났어요!' : ''));
}
async function revive() {
  if (!await AK.confirm('탈락한 학생을 모두 부활시킬까요?')) return;
  await act('hostRevive');
  SFX.revive(); FX.confetti(120); toast('💫 패자부활! 모두 다시 도전해요!');
}

/* ── 최종 결과 ── */
function renderFinal() {
  if (V.teamMode && V.standings.length) return renderTeamFinal();
  var ps = players(), survival = V.cfg && V.cfg.mode === 'survival';
  var winners = survival ? ps.filter(function (p) { return p.alive; }) : [];
  var ranked = ps.slice().sort(function (a, b) { return survival ? ((b.alive ? 1 : 0) - (a.alive ? 1 : 0) || (b.ok || 0) - (a.ok || 0)) : ((b.sc || 0) - (a.sc || 0) || (b.ok || 0) - (a.ok || 0)); });
  var played = V.played, head;
  if (survival && winners.length) {
    head = '<div class="pop">' + bellSVG(stageOn() ? 130 : 260) + '</div><h1 class="title glow">골든벨을 울렸어요!</h1>' +
      '<p class="subtitle" style="font-size:24px">' + played + '문제를 끝까지 통과한 ' + winners.length + '명</p>' +
      (stageOn() ? cheerHtml(winners, function () { return '골든벨!'; }) : '<div class="winners">' + winners.map(function (w) { return '<span class="pop">' + esc(w.n) + '</span>'; }).join('') + '</div>');
  } else if (survival) {
    head = '<h1 class="title">수고했어요!</h1><p class="subtitle" style="font-size:24px">이번에는 골든벨을 울린 사람이 없어요. 다음에 다시 도전!</p>';
  } else {
    head = '<div class="pop">' + bellSVG(stageOn() ? 120 : 200) + '</div><h1 class="title glow">최종 순위</h1>' + (stageOn()
      ? cheerHtml(ranked.slice(0, 3), function (p, i) { return (i + 1) + '등 ' + (p.sc || 0) + '점'; })
      : '<div class="winners">' + ranked.slice(0, 3).map(function (w, i) { return '<span class="pop">' + ['🥇', '🥈', '🥉'][i] + ' ' + esc(w.n) + ' ' + (w.sc || 0) + '점</span>'; }).join('') + '</div>');
  }
  $('stage').innerHTML = '<div class="center fadein" style="min-height:80vh">' + head +
    '<table class="rank" style="margin-top:16px">' + ranked.slice(0, 15).map(function (p, i) {
      return '<tr><td>' + (i + 1) + '</td><td>' + esc(p.n) + '</td><td>맞힘 ' + (p.ok || 0) + ' / ' + played + '</td><td>' + (survival ? (p.alive ? '🔔 생존' : (p.out > 0 ? p.out + '번에서 탈락' : '관전')) : (p.sc || 0) + '점') + '</td></tr>';
    }).join('') + '</table>' +
    '<div class="actions" style="justify-content:center"><button class="btn" onclick="toRooms()">방 목록</button>' + mklFinalBtn() + '<button class="btn gold" onclick="act(\'hostNewGame\')">🔁 이 방에서 새 게임</button></div>' +
    '<p class="muted" style="font-size:14px">결과는 방 목록의 📊 결과 기록에 저장됐어요. 이번에 낸 문제는 이 방에서 다시 나오지 않아요.</p></div>';
  SFX.fanfare();
  if (!survival || winners.length) { setTimeout(function () { SFX.bell(3); }, 1500); FX.confetti(260); FX.fireworks(7); }
}
function renderTeamFinal() {
  var st = V.standings, win = st[0], played = V.played;
  var wins = st.filter(function (t) { return t.avg === win.avg; }), winIds = wins.map(function (t) { return t.id; });
  var ms = players().filter(function (p) { return winIds.indexOf(p.t) >= 0; });
  var mvps = V.teams.map(function (t) { var m = players().filter(function (p) { return p.t === t.id; }).sort(function (a, b) { return (b.sc || 0) - (a.sc || 0); })[0]; return m ? { t: t, m: m } : null; }).filter(Boolean);
  $('stage').innerHTML = '<div class="center fadein" style="min-height:80vh;gap:14px">' +
    '<div class="pop">' + bellSVG(200) + '</div>' +
    '<h1 class="title glow"' + (wins.length > 1 ? ' style="font-size:clamp(34px,4vw,60px)"' : '') + '>🏆 ' + wins.map(function (t) { return esc(t.name); }).join(' · ') + (wins.length > 1 ? ' 공동 우승!' : ' 우승!') + '</h1>' +
    '<p class="subtitle" style="font-size:22px">팀원 평균 <b style="color:var(--gold)">' + win.avg + '점</b> · ' + played + '문제</p>' +
    (stageOn() ? cheerHtml(ms, function () { return '우승!'; }) : '<div class="winners">' + ms.map(function (p) { return '<span class="pop" style="background:' + (teamById(p.t) || win).color + '">' + esc(p.n) + '</span>'; }).join('') + '</div>') +
    '<div class="card" style="width:min(900px,94vw);margin-top:10px"><h3>팀 순위</h3>' + teamBarsHtml(st, true) + '</div>' +
    '<div class="muted">팀별 최고 득점: ' + mvps.map(function (x) { return '<b style="color:' + x.t.color + '">' + esc(x.t.name) + '</b> ' + esc(x.m.n) + '(' + (x.m.sc || 0) + '점)'; }).join(' · ') + '</div>' +
    '<div class="actions" style="justify-content:center"><button class="btn" onclick="toRooms()">방 목록</button>' + mklFinalBtn() + '<button class="btn gold" onclick="act(\'hostNewGame\')">🔁 같은 팀으로 새 게임</button></div>' +
    '<p class="muted" style="font-size:14px">결과는 방 목록의 📊 결과 기록에 팀 이름과 함께 저장됐어요.</p></div>';
  growBars($('stage'));
  SFX.fanfare(); setTimeout(function () { SFX.bell(3); }, 1500); FX.confetti(260); FX.fireworks(7);
}

/* ════════════ 문제 추가 (Firebase bank/custom에 저장) ════════════ */
function openAdd() {
  var uniq = function (a) { return Array.from(new Set(a.filter(Boolean))); };
  var all = Bank.all();
  $('subjList').innerHTML = uniq(all.map(function (q) { return q.subj; })).map(function (v) { return '<option value="' + esc(v) + '">'; }).join('');
  $('catList').innerHTML = uniq(all.map(function (q) { return q.cat; })).map(function (v) { return '<option value="' + esc(v) + '">'; }).join('');
  $('subList').innerHTML = uniq(all.map(function (q) { return q.sub; })).map(function (v) { return '<option value="' + esc(v) + '">'; }).join('');
  $('lesList').innerHTML = uniq(all.map(function (q) { return q.les; })).map(function (v) { return '<option value="' + esc(v) + '">'; }).join('');
  if (!$('aSubj').value) { var last = store('gb_lastSubj') || { subj: '', cat: '' }; $('aSubj').value = last.subj; $('aCat').value = last.cat; }
  addTypeChanged();
}
function addTypeChanged() {
  var t = $('aType').value;
  $('aChWrap').classList.toggle('hidden', t !== '객관식');
  $('aA').classList.toggle('hidden', t !== '단답');
  $('aAltWrap').classList.toggle('hidden', t !== '단답');
  $('aAox').classList.toggle('hidden', t !== 'OX');
  $('aAmc').classList.toggle('hidden', t !== '객관식');
}
async function saveAdd() {
  var t = $('aType').value;
  var q = {
    subj: $('aSubj').value.trim(), cat: $('aCat').value.trim(),
    sub: $('aSub').value.trim(), les: $('aLes').value.trim(), topic: $('aTopic').value.trim(),
    diff: $('aDiff').value, type: t, q: $('aQ').value.trim(),
    ch: [$('aC1').value.trim(), $('aC2').value.trim(), $('aC3').value.trim(), $('aC4').value.trim()],
    a: t === 'OX' ? $('aAox').value : t === '객관식' ? $('aAmc').value : $('aA').value.trim(),
    alts: t === '단답' ? $('aAlt').value.trim() : '', exp: $('aExp').value.trim(), page: $('aPage').value.trim(),
    img: Bank.safeImg($('aImg').value), use: true
  };
  if (!q.sub) q.sub = '전체';
  if (!q.les) q.les = '전체';
  if (!q.subj || !q.q || !q.a) { toast('과목, 문제, 정답은 꼭 써 주세요.'); return; }
  if ($('aImg').value.trim() && !q.img) { toast('그림 주소는 https://로 시작해야 해요.'); return; }
  if (t === '객관식') {
    var nCh = q.ch.filter(Boolean).length;
    if (nCh < 2) { toast('객관식은 보기를 2개 이상 써 주세요.'); return; }
    if (!q.ch[+q.a - 1]) { toast('정답 번호의 보기가 비어 있어요.'); return; }
  } else q.ch = ['', '', '', ''];
  store('gb_lastSubj', { subj: q.subj, cat: q.cat });
  q.id = Bank.nextId(q.sub, q.subj); q.at = FB.ts();
  try {
    var key = q.id.replace(/[.#$\[\]\/]/g, '_');
    await FB.set('bank/custom/' + key, q);
    await reloadBank();
    toast('저장했어요! (ID: ' + q.id + ')');
    ['aQ', 'aC1', 'aC2', 'aC3', 'aC4', 'aA', 'aAlt', 'aExp', 'aPage', 'aImg'].forEach(function (i) { $(i).value = ''; });
  } catch (e) { err(e); }
}

function toggleMute() { SFX.setMute(!SFX.isMuted()); $('muteBtn').textContent = SFX.isMuted() ? '🔇' : '🔊'; }

/* ════════════ 시작 ════════════ */
$('loginBell').innerHTML = bellSVG(150);
$('stageBtn').textContent = stageOn() ? '🏷 이름표로' : '🧑‍🎓 캐릭터로';
/* 🛡️ 보안 규칙 도우미 (js/rules-card.js): 최신인지 확인 + 규칙 복사 + Firebase 규칙 화면 바로가기. 규칙을 바꾸면 RULES_VER 와 database.rules.json 의 _rv 를 함께 올린다 */
var RULES_VER = 'r20261218a';
function rulesCard(el) { if (window.RulesCard && window.FB) RulesCard.mount({ ver: RULES_VER, projectId: FB.projectId, dbURL: FB.dbURL, card: el || null, get: function (p) { return FB.get(p); } }); }
fbReady.then(async function () {
  rulesCard(null);
  if (await isHostNow()) afterLogin(); else show('scrLogin');
}, function (e) { fbFail(e); });
