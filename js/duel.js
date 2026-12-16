/**
 * 도전! 골든벨 — ⚔️ 1대1 대결 (practice.html, 2026-12-11)
 *
 * 혼자 연습 화면에서 친구 한 명과 같은 문제 7개를 동시에 풀어 겨룬다. 선생님 없이 학생끼리 한다.
 *  - 만나는 길 두 가지: ① 방 만들기 → 4자리 코드를 친구에게 알려 줌  ② 대결 대기실에 있는 친구에게 [대결 신청]
 *  - 점수: 맞히면 100점 + 빨리 낼수록 최대 50점. 7문제 합계가 높은 쪽이 이김(같으면 무승부)
 *  - 전적(승·패·무)과 등급: 이기면 +3, 비기면 +2, 져도 +1 (끝까지 한 것에 주는 점수) → 등급 GRADES
 *
 * Firebase (보안 규칙 database.rules.json 의 "duel")
 *   duel/rec/{uid}      {n, g, w, l, d, p, at}   내 전적 — 내 것만 쓰기, 한 번에 한 판씩만 늘어남
 *   duel/lobby/{uid}    {n, g, p, at}            대결 대기실에 있는 사람 (나가면·끊기면 지워짐)
 *   duel/invite/{uid}   {from, n, g, code, at}   나에게 온 대결 신청 (받는 사람만 읽음)
 *   duel/rooms/{코드}   {created, st: wait|play|done, host{uid,n,g,p}, guest{…}, qs[문제 7개], cur{i,startAt},
 *                        ans/{uid}/{i} {a, ok, pts}, left/{uid}, recd/{uid}}
 *
 * 문제는 방을 만든 쪽이 '혼자 연습'에서 고른 범위에서 뽑아 방에 통째로 넣는다(두 기기의 문제은행이 달라도 같은 문제).
 * 채점은 각자 기기가 한다 — 혼자 연습 문제는 원래 정답이 기기에 있으므로(연습용), 친구끼리 재미로 하는 대결이다.
 * 진행(다음 문제로 넘기기)은 방장이 하고, 방장이 멈추면 4초 뒤 상대가 대신 넘긴다. 한쪽이 나가면 남은 쪽이 이긴다.
 */
'use strict';
var Duel = (function () {
  var N_Q = 7, ROOM_OLD = 30 * 60000;
  var GRADES = [[0, '🌱', '새싹'], [10, '🥉', '도전자'], [30, '🥈', '실력자'], [60, '🥇', '고수'], [100, '💎', '달인'], [160, '👑', '골든벨 왕']];
  var fast = function () { return window.__duelFast || 1; };            // 시험할 때 시간을 줄인다
  var CD = function () { return 3500 / fast(); }, RV = function () { return 3400 / fast(); };
  var limitOf = function (q) { return (q.type === '단답' ? 25000 : 15000) / fast(); };

  var FBx = null, me = null, rec = null, code = '', room = null, offs = [], tick = 0;
  var lastKey = '', advT = 0, advFor = -1, sentFor = -1, finished = false, inLobby = false;

  function gradeOf(p) { var g = GRADES[0]; GRADES.forEach(function (x) { if ((p || 0) >= x[0]) g = x; }); return g; }
  function nextGrade(p) { for (var i = 0; i < GRADES.length; i++) if ((p || 0) < GRADES[i][0]) return GRADES[i]; return null; }
  function gradeHtml(p) { var g = gradeOf(p); return '<span class="du-grade">' + g[1] + ' ' + g[2] + '</span>'; }
  function recText(r) { r = r || {}; return (r.w || 0) + '승 ' + (r.l || 0) + '패' + (r.d ? ' ' + r.d + '무' : ''); }
  function app(h) { $('app').innerHTML = h; }
  function myName() { return String(store('gb_name') || '').trim().slice(0, 12); }
  function stopRoom() { offs.forEach(function (f) { f(); }); offs = []; clearInterval(tick); tick = 0; clearTimeout(advT); advT = 0; advFor = -1; sentFor = -1; lastKey = ''; room = null; code = ''; finished = false; }
  function leaveLobby() { if (inLobby && FBx) { inLobby = false; FBx.remove('duel/lobby/' + FBx.uid).catch(function () {}); } }
  function fail(e) {
    var perm = /permission/i.test(String((e && (e.code || e.message)) || e));
    app('<div class="pr-card pr-big"><h2>⚔️ 1대1 대결</h2><p>' + (perm ? '아직 대결을 할 수 없어요. 선생님이 골든벨 <b>보안 규칙</b>을 새로 게시하면 열려요.' : '인터넷 연결이 필요해요. 잠시 뒤 다시 해 보세요.') +
      '</p><div class="pr-row"><button class="btn" id="duBack">← 혼자 연습으로</button></div></div>');
    $('duBack').onclick = quitAll;
  }
  function quitAll() { stopWatch(); stopRoom(); leaveLobby(); PR.home(); }

  /* ───────── 대결 홈: 내 전적 · 방 만들기 · 코드로 들어가기 · 대기실 · 순위 ───────── */
  var homeOffs = [];
  function stopWatch() { homeOffs.forEach(function (f) { f(); }); homeOffs = []; }
  function home() {
    stopRoom(); stopWatch();
    app('<div class="pr-card pr-big"><p class="muted">대결을 준비하는 중…</p></div>');
    fbReady.then(function (FB) {
      FBx = FB;
      return FB.get('duel/rec/' + FB.uid);
    }).then(function (r) {
      rec = r || { w: 0, l: 0, d: 0, p: 0 };
      if (!myName()) return askName();
      me = { uid: FBx.uid, n: myName(), g: PR.set.g === 'f' ? 'f' : 'm' };
      drawHome({}, []);
      // 대기실에 내 이름 올리기 (끊기면 저절로 지워짐)
      var lp = 'duel/lobby/' + me.uid;
      if (FBx.onDisc) FBx.onDisc(lp).remove();
      inLobby = true;
      FBx.set(lp, { n: me.n, g: me.g, p: rec.p || 0, at: FBx.ts() }).catch(fail);
      var lobby = {}, top = [];
      homeOffs.push(FBx.on('duel/lobby', function (v) { lobby = v || {}; if (!code) drawHome(lobby, top); }, fail));
      homeOffs.push(FBx.on('duel/invite/' + me.uid, function (v) { if (v && !code) drawInvite(v); else if (!v && $('duInv')) $('duInv').innerHTML = ''; }));
      FBx.get('duel/rec').then(function (all) {
        top = Object.keys(all || {}).map(function (u) { return Object.assign({ uid: u }, all[u]); }).filter(function (x) { return (x.w || 0) + (x.l || 0) + (x.d || 0) > 0; })
          .sort(function (a, b) { return (b.p || 0) - (a.p || 0) || (b.w || 0) - (a.w || 0); }).slice(0, 10);
        if (!code) drawHome(lobby, top);
      }).catch(function () {});
    }).catch(fail);
  }
  function askName() {
    app('<div class="pr-card"><h3>⚔️ 대결에서 쓸 이름</h3><p class="muted">친구가 알아볼 수 있게 써 주세요 (예: 7 김하늘)</p>' +
      '<div class="pr-ans"><input id="duName" maxlength="12" placeholder="내 이름"><button class="btn gold" id="duNameOk">확인</button></div></div>' +
      '<div class="pr-row"><button class="btn ghost" id="duBack">← 혼자 연습으로</button></div>');
    var ok = function () { var v = $('duName').value.trim().replace(/\s+/g, ' ').slice(0, 12); if (!v) return $('duName').focus(); store('gb_name', v); home(); };
    $('duNameOk').onclick = ok; $('duName').onkeydown = function (e) { if (e.key === 'Enter') ok(); };
    $('duBack').onclick = quitAll;
  }
  function drawHome(lobby, top) {
    var keep = $('duCode') ? $('duCode').value : '', focus = document.activeElement && document.activeElement.id === 'duCode';
    var ng = nextGrade(rec.p), now = FBx.now();
    var others = Object.keys(lobby).filter(function (u) { return u !== me.uid && lobby[u] && lobby[u].n && now - (lobby[u].at || now) < 2 * 3600000; });
    app('<h1 class="pr-title">⚔️ 1대1 대결</h1>' +
      '<div class="pr-card du-me">' + AV.svg({ g: me.g, pose: 'show', face: 'smile', board: { kind: 'text', text: me.n.slice(0, 6) } }) +
        '<div><div class="du-rec">' + gradeHtml(rec.p) + ' <b>' + recText(rec) + '</b></div>' +
        '<div class="muted">대결 점수 ' + (rec.p || 0) + '점' + (ng ? ' · ' + ng[1] + ' ' + ng[2] + '까지 ' + (ng[0] - (rec.p || 0)) + '점' : ' · 최고 등급!') + '</div>' +
        '<button class="btn ghost du-small" id="duRename">이름 바꾸기</button></div></div>' +
      '<div id="duInv"></div>' +
      '<div class="pr-card"><h3>① 친구와 코드로 만나기</h3><p class="muted" style="margin:0 0 10px">방을 만들어 코드를 알려 주거나, 친구가 알려 준 코드를 넣어요.</p>' +
        '<button class="btn gold pr-go" id="duMake">🚪 방 만들기</button>' +
        '<div class="pr-ans" style="margin-top:10px"><input id="duCode" inputmode="numeric" maxlength="4" placeholder="방 코드 4자리"><button class="btn" id="duJoin">들어가기</button></div>' +
        '<div class="err" id="duErr" style="color:var(--bad);min-height:22px;margin-top:6px"></div></div>' +
      '<div class="pr-card"><h3>② 지금 대결을 기다리는 친구 <span class="muted" style="font-size:15px">' + others.length + '명</span></h3>' +
        (others.length ? '<div class="du-list">' + others.map(function (u) { var o = lobby[u]; return '<div class="du-row"><span class="du-who">' + gradeOf(o.p)[1] + ' ' + esc(o.n) + '</span><button class="btn" data-ch="' + esc(u) + '">대결 신청</button></div>'; }).join('') + '</div>'
          : '<p class="muted">아직 아무도 없어요. 친구에게 "골든벨 혼자 연습 → 1대1 대결"로 들어오라고 해 보세요.</p>') + '</div>' +
      (top.length ? '<div class="pr-card"><h3>🏆 우리 반 대결 순위</h3><ol class="du-top">' + top.map(function (x) { return '<li class="' + (x.uid === me.uid ? 'me' : '') + '"><span>' + gradeOf(x.p)[1] + ' ' + esc(x.n || '?') + '</span><span class="muted">' + recText(x) + ' · ' + (x.p || 0) + '점</span></li>'; }).join('') + '</ol></div>' : '') +
      '<p class="muted" style="text-align:center;font-size:14px">문제는 방을 만든 사람이 혼자 연습에서 고른 범위에서 ' + N_Q + '개가 나와요.</p>' +
      '<div class="pr-row"><button class="btn ghost" id="duBack">← 혼자 연습으로</button></div>');
    if (keep) $('duCode').value = keep; if (focus) $('duCode').focus();
    $('duBack').onclick = quitAll;
    $('duRename').onclick = function () { store('gb_name', ''); leaveLobby(); stopWatch(); askName(); };
    $('duMake').onclick = function () { makeRoom(null); };
    $('duJoin').onclick = function () { joinRoom($('duCode').value); };
    $('duCode').onkeydown = function (e) { if (e.key === 'Enter') joinRoom($('duCode').value); };
    $('app').querySelectorAll('[data-ch]').forEach(function (b) { b.onclick = function () { makeRoom(b.dataset.ch); }; });
  }
  function drawInvite(v) {
    if (!$('duInv')) return;
    $('duInv').innerHTML = '<div class="pr-card du-invite"><b>⚔️ ' + esc(v.n || '친구') + '</b> 님이 대결을 신청했어요!' +
      '<div class="pr-row"><button class="btn gold" id="duAcc">받기</button><button class="btn ghost" id="duDec">다음에</button></div></div>';
    SFX.bell && SFX.bell(1);
    $('duAcc').onclick = function () { FBx.remove('duel/invite/' + me.uid).catch(function () {}); joinRoom(v.code); };
    $('duDec').onclick = function () { FBx.remove('duel/invite/' + me.uid).catch(function () {}); };
  }

  /* ───────── 방 만들기 · 들어가기 ───────── */
  function pickQs() {
    var pool = PR.pool().slice(), DPT = { 하: 1, 중: 2, 상: 3 };
    for (var i = pool.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    return pool.slice(0, N_Q).sort(function (a, b) { return (DPT[a.diff] || 2) - (DPT[b.diff] || 2); }).map(function (q) {
      return { type: q.type, q: q.q, ch: q.type === '객관식' ? q.ch : [], a: q.a, alts: q.alts || [], exp: q.exp || '', diff: q.diff, img: q.img || '', subj: q.subj || '', sub: q.sub || '' };
    });
  }
  function normQ(q) { return Object.assign({}, q, { ch: arr(q.ch).concat(['', '', '', '']).slice(0, 4), alts: arr(q.alts) }); }
  async function makeRoom(inviteUid) {
    SFX.unlock();
    var qs = pickQs();
    if (qs.length < 3) return toast('혼자 연습에서 범위를 더 골라 주세요 (문제가 3개는 있어야 해요)');
    try {
      var c = '';
      for (var k = 0; k < 8 && !c; k++) {
        var t = String(1000 + Math.floor(Math.random() * 9000)), old = await FBx.get('duel/rooms/' + t);
        if (!old || old.st === 'done' || FBx.now() - (old.created || 0) > ROOM_OLD) c = t;
      }
      if (!c) return toast('방을 만들지 못했어요. 다시 눌러 주세요.');
      await FBx.set('duel/rooms/' + c, { created: FBx.ts(), st: 'wait', host: { uid: me.uid, n: me.n, g: me.g, p: rec.p || 0 }, qs: qs });
      if (inviteUid) await FBx.set('duel/invite/' + inviteUid, { from: me.uid, n: me.n, g: me.g, code: c, at: FBx.ts() });
      enter(c, inviteUid);
    } catch (e) { fail(e); }
  }
  async function joinRoom(v) {
    SFX.unlock();
    var c = String(v || '').replace(/[^0-9]/g, ''), err = function (m) { if ($('duErr')) $('duErr').textContent = m; else toast(m); };
    if (c.length !== 4) return err('방 코드 4자리를 써 주세요.');
    try {
      var r = await FBx.get('duel/rooms/' + c);
      if (!r || r.st !== 'wait' || FBx.now() - (r.created || 0) > ROOM_OLD) return err('그런 방이 없거나 이미 시작했어요. 코드를 확인해 주세요.');
      if (r.host && r.host.uid === me.uid) return enter(c);
      if (r.guest && r.guest.uid !== me.uid) return err('이미 다른 친구가 들어간 방이에요.');
      await FBx.set('duel/rooms/' + c + '/guest', { uid: me.uid, n: me.n, g: me.g, p: rec.p || 0 });
      enter(c);
    } catch (e) { fail(e); }
  }
  function enter(c, invited) {
    stopWatch(); leaveLobby(); stopRoom();
    code = c; enter.invited = invited || '';
    if (FBx.onDisc) FBx.onDisc('duel/rooms/' + c + '/left/' + me.uid).set(true);
    offs.push(FBx.on('duel/rooms/' + c, onRoom, fail));
    tick = setInterval(step, 200);
  }
  function role() { return room && room.host && room.host.uid === me.uid ? 'host' : 'guest'; }
  function opp() { return room ? (role() === 'host' ? room.guest : room.host) : null; }
  function ansOf(uid, i) { return room && room.ans && room.ans[uid] ? room.ans[uid][i] : null; }
  function totals() {
    var t = {}; [room.host, room.guest].forEach(function (p) { if (!p) return; var a = (room.ans || {})[p.uid] || {}; t[p.uid] = Object.keys(a).reduce(function (s, k) { return s + ((a[k] && a[k].pts) || 0); }, 0); });
    return t;
  }
  function leave() {
    var c = code, r = room, wasHost = r && role() === 'host';
    stopRoom();
    if (c && FBx) {
      if (wasHost && r.st !== 'play') { FBx.remove('duel/rooms/' + c).catch(function () {}); if (enter.invited) FBx.remove('duel/invite/' + enter.invited).catch(function () {}); }
      else FBx.set('duel/rooms/' + c + '/left/' + me.uid, true).catch(function () {});
    }
    home();
  }

  /* ───────── 방 상태가 바뀔 때 ───────── */
  function onRoom(r) {
    if (!code) return;
    if (!r) { if (!finished) { toast('방이 닫혔어요.'); var f = home; stopRoom(); f(); } return; }
    room = r; room.qs = arr(r.qs).map(normQ);
    var o = opp();
    if (r.st === 'wait') {
      if (o && r.left && r.left[o.uid]) { if (role() === 'host') FBx.update('duel/rooms/' + code, { guest: null, left: null }).catch(function () {}); else { toast('방을 만든 친구가 나갔어요.'); leave(); } return; }
      if (role() === 'host' && r.guest) { FBx.update('duel/rooms/' + code, { st: 'play', cur: { i: 0, startAt: FBx.now() + CD() } }).catch(fail); return; }
      drawWait(); return;
    }
    if (r.st === 'play' && o && r.left && r.left[o.uid]) { FBx.update('duel/rooms/' + code, { st: 'done', forfeit: o.uid }).catch(function () {}); return; }
    if (r.st === 'done') { drawDone(); return; }
    step();
  }
  function drawWait() {
    var key = 'wait:' + (room.guest ? 1 : 0); if (key === lastKey) return; lastKey = key;
    var host = role() === 'host';
    app('<div class="pr-card pr-big"><h2>' + (host ? (enter.invited ? '대결 신청을 보냈어요' : '친구에게 이 코드를 알려 주세요') : '곧 시작해요!') + '</h2>' +
      (host ? '<div class="du-code">' + code.split('').map(function (d) { return '<span>' + d + '</span>'; }).join('') + '</div><p class="muted">' + (enter.invited ? '친구가 받으면 바로 시작해요. 코드로 들어와도 돼요.' : '친구는 "1대1 대결 → 친구 방 코드"에 이 숫자를 넣으면 돼요.') + '</p>'
        : '<p class="muted">' + esc(room.host.n) + ' 님의 방이에요.</p>') +
      '<div class="pr-row"><button class="btn ghost" id="duLeave">나가기</button></div></div>');
    $('duLeave').onclick = leave;
  }

  /* ───────── 문제 풀기: 0.2초마다 지금 무엇을 보여 줄지 정한다 ───────── */
  function step() {
    if (!room || room.st !== 'play' || !room.cur) return;
    var i = room.cur.i, q = room.qs[i]; if (!q) return;
    var now = FBx.now(), start = room.cur.startAt, end = start + limitOf(q), o = opp();
    var mine = ansOf(me.uid, i), his = o ? ansOf(o.uid, i) : null;
    if (now < start) { draw('cd:' + i + ':' + Math.ceil((start - now) / 1000 * fast()), function () { drawCount(i, Math.ceil((start - now) / 1000 * fast())); }); return; }
    // 시간이 끝났는데 아직 안 냈으면: 쓰던 답을 내거나 빈 답으로
    if (!mine && now >= end && sentFor !== i) { submit($('duAns') ? $('duAns').value : ''); return; }
    if (mine && his) {
      draw('rv:' + i, function () { drawReveal(i); });
      if (advFor !== i) {   // 다음 문제로: 방장이 넘기고, 방장이 멈추면 상대가 4초 뒤 대신
        advFor = i; clearTimeout(advT);
        advT = setTimeout(function () {
          if (!room || room.st !== 'play' || !room.cur || room.cur.i !== i) return;
          FBx.update('duel/rooms/' + code, i + 1 < room.qs.length ? { cur: { i: i + 1, startAt: FBx.now() + CD() } } : { st: 'done' }).catch(function () {});
        }, RV() + (role() === 'host' ? 0 : 4000 / fast()));
      }
      return;
    }
    draw('q:' + i + ':' + (mine ? 1 : 0) + ':' + (his ? 1 : 0), function () { drawQ(i, mine, his); });
    var bar = $('duBar'); if (bar) bar.style.width = Math.max(0, Math.min(100, (end - now) / (end - start) * 100)) + '%';
    // 상대가 끝까지 답을 못 올리는 경우(연결 문제): 마감 3초 뒤 상대 몫을 '못 냄'으로 보고 진행
    if (mine && !his && o && now > end + 3000 / fast() && !step.ghost) { step.ghost = i + 1; FBx.set('duel/rooms/' + code + '/ans/' + o.uid + '/' + i, { a: '', ok: false, pts: 0, ghost: true }).catch(function () {}); }
    if (step.ghost && step.ghost !== i + 1) step.ghost = 0;
  }
  function draw(key, fn) { if (key === lastKey) return; lastKey = key; fn(); }
  function scoreBar() {
    var t = totals(), o = opp() || { n: '?', uid: '' };
    return '<div class="du-score"><span class="me">' + esc(me.n) + ' <b>' + (t[me.uid] || 0) + '</b></span><span class="vs">VS</span><span><b>' + (t[o.uid] || 0) + '</b> ' + esc(o.n) + '</span></div>';
  }
  function drawCount(i, n) {
    app(scoreBar() + '<div class="pr-card pr-big"><p class="muted">' + (i + 1) + ' / ' + room.qs.length + ' 번째 문제</p><div class="du-count pop">' + Math.max(1, n) + '</div></div>');
    if (n <= 3) SFX.tick();
  }
  function drawQ(i, mine, his) {
    var q = room.qs[i], ch = '', keep = $('duAns') ? $('duAns').value : '';
    if (q.type === 'OX') ch = '<div class="pr-ch ox"><button data-a="O">O</button><button data-a="X">X</button></div>';
    else if (q.type === '객관식') ch = '<div class="pr-ch">' + q.ch.map(function (c, k) { return c ? '<button data-a="' + (k + 1) + '">' + MARKS[k] + ' ' + esc(c) + '</button>' : ''; }).join('') + '</div>';
    else ch = '<div class="pr-ans"><input id="duAns" autocomplete="off" maxlength="40" placeholder="답을 써 주세요"><button class="btn gold" id="duSend">내기</button></div>';
    app(scoreBar() + '<div class="pr-card">' +
      '<div class="pr-top"><span>' + (i + 1) + ' / ' + room.qs.length + ' <span class="diff d' + q.diff + '" style="padding:2px 10px;border-radius:99px;color:#111">' + q.diff + '</span></span>' +
      '<span class="du-opp">' + (his ? '✔ ' + esc(opp().n) + ' 냈어요' : '✍️ ' + esc((opp() || {}).n || '') + ' 푸는 중') + '</span></div>' +
      '<div class="pr-bar"><i id="duBar" style="width:100%"></i></div>' +
      '<div class="pr-q">' + esc(q.q) + (q.img ? '<img src="' + esc(q.img) + '" alt="" referrerpolicy="no-referrer">' : '') + '</div>' + ch +
      (mine ? '<p class="du-wait">✔ 냈어요! 친구를 기다려요…</p>' : '') + '</div>' +
      '<div class="pr-row"><button class="btn ghost" id="duLeave">그만하기 (지는 것으로 돼요)</button></div>');
    $('duLeave').onclick = async function () { if (await AK.confirm('지금 나가면 진 것으로 기록돼요. 나갈까요?')) leave(); };
    if (mine) { $('app').querySelectorAll('[data-a],#duAns,#duSend').forEach(function (b) { b.disabled = true; if (b.dataset && b.dataset.a === mine.a) b.classList.add('sel'); }); if ($('duAns')) $('duAns').value = mine.a; return; }
    $('app').querySelectorAll('[data-a]').forEach(function (b) { b.onclick = function () { submit(b.dataset.a); }; });
    if ($('duSend')) {
      if (keep) $('duAns').value = keep;
      $('duSend').onclick = function () { if ($('duAns').value.trim()) submit($('duAns').value); else $('duAns').focus(); };
      $('duAns').onkeydown = function (e) { if (e.key === 'Enter' && $('duAns').value.trim()) submit($('duAns').value); };
      setTimeout(function () { $('duAns') && !$('duAns').disabled && $('duAns').focus(); }, 50);
    }
  }
  function submit(a) {
    if (!room || !room.cur) return;
    var i = room.cur.i; if (sentFor === i || ansOf(me.uid, i)) return;
    sentFor = i;
    var q = room.qs[i], now = FBx.now(), start = room.cur.startAt, lim = limitOf(q);
    a = String(a == null ? '' : a).trim().slice(0, 40);
    var ok = !!a && now <= start + lim + 1500 && Bank.isRight(q, a);
    var pts = ok ? 100 + Math.round(50 * Math.max(0, Math.min(1, 1 - (now - start) / lim))) : 0;
    SFX.submit();
    FBx.set('duel/rooms/' + code + '/ans/' + me.uid + '/' + i, { a: a, ok: ok, pts: pts }).catch(function () { sentFor = -1; });
  }
  function drawReveal(i) {
    var q = room.qs[i], o = opp(), m = ansOf(me.uid, i), h = ansOf(o.uid, i);
    var one = function (p, a, mineSide) {
      var shown = q.type === '객관식' && a.a ? MARKS[+a.a - 1] : String(a.a || '').slice(0, 8);
      return '<div class="du-side ' + (a.ok ? 'ok' : 'no') + '">' + AV.svg({ g: p.g === 'f' ? 'f' : 'm', pose: a.ok ? 'cheer' : 'show', face: a.ok ? 'happy' : 'sad', board: AV.answerBoard(q.type, shown, a.ok ? 'ok' : 'no') }) +
        '<div class="nm">' + esc(p.n) + (mineSide ? ' (나)' : '') + '</div><div class="pt">' + (a.ok ? '+' + a.pts : a.a ? '❌' : '⏰') + '</div></div>';
    };
    app(scoreBar() + '<div class="pr-card"><div class="du-vs">' + one(me, m, true) + one(o, h, false) + '</div>' +
      '<div class="du-answer">정답 <b>' + esc(Bank.answerText(q)) + '</b>' + (q.exp ? '<br><span class="muted">' + esc(q.exp) + '</span>' : '') + '</div></div>');
    if (m.ok) { SFX.go(); } else SFX.beep();
  }

  /* ───────── 끝: 승패 · 전적 · 등급 ───────── */
  function drawDone() {
    if (lastKey === 'done') return; lastKey = 'done'; finished = true;
    clearInterval(tick); tick = 0; clearTimeout(advT);
    var o = opp() || { n: '친구', uid: '', g: 'm' }, t = totals(), mineT = t[me.uid] || 0, hisT = t[o.uid] || 0;
    var res = room.forfeit ? (room.forfeit === me.uid ? 'l' : 'w') : mineT > hisT ? 'w' : mineT < hisT ? 'l' : 'd';
    var before = rec.p || 0, gain = res === 'w' ? 3 : res === 'd' ? 2 : 1;
    var done = room.recd && room.recd[me.uid];
    var paint = function () {
      var g0 = gradeOf(before), g1 = gradeOf(rec.p), up = g1[0] > g0[0];
      var marks = function (uid) { return room.qs.map(function (_, k) { var a = ansOf(uid, k); return '<i class="' + (a ? (a.ok ? 'ok' : 'no') : '') + '"></i>'; }).join(''); };
      app('<div class="pr-card pr-big du-end ' + res + '">' +
        '<h2>' + (res === 'w' ? '🏆 이겼어요!' : res === 'd' ? '🤝 비겼어요!' : '아쉽게 졌어요') + '</h2>' +
        (room.forfeit ? '<p class="muted">' + (room.forfeit === me.uid ? '중간에 나가서 진 것으로 됐어요.' : esc(o.n) + ' 님이 중간에 나갔어요.') + '</p>' : '') +
        '<div class="du-vs">' +
          '<div class="du-side ' + (res === 'w' ? 'ok' : '') + '">' + AV.svg({ g: me.g, pose: res === 'w' ? 'cheer' : 'show', face: res === 'l' ? 'sad' : 'happy', board: { kind: 'text', text: mineT + '점' } }) + '<div class="nm">' + esc(me.n) + ' (나)</div><div class="du-marks">' + marks(me.uid) + '</div></div>' +
          '<div class="du-side ' + (res === 'l' ? 'ok' : '') + '">' + AV.svg({ g: o.g === 'f' ? 'f' : 'm', pose: res === 'l' ? 'cheer' : 'show', face: res === 'w' ? 'sad' : 'happy', board: { kind: 'text', text: hisT + '점' } }) + '<div class="nm">' + esc(o.n) + '</div><div class="du-marks">' + marks(o.uid) + '</div></div>' +
        '</div>' +
        '<p class="du-rec">' + gradeHtml(rec.p) + ' <b>' + recText(rec) + '</b> · 대결 점수 ' + (rec.p || 0) + '점 <span class="du-gain">+' + gain + '</span></p>' +
        (up ? '<p class="du-up pop">🎉 등급이 올랐어요! ' + g1[1] + ' ' + g1[2] + '</p>' : '') +
        '</div><div class="pr-row"><button class="btn gold" id="duAgain">⚔️ 다시 대결하러 가기</button><button class="btn ghost" id="duBack">← 혼자 연습으로</button></div>');
      $('duAgain').onclick = function () { leave(); };
      $('duBack').onclick = function () { var c = code, h = role() === 'host'; stopRoom(); if (h) FBx.remove('duel/rooms/' + c).catch(function () {}); quitAll(); };
      if (res === 'w') { FX.confetti(180); SFX.fanfare && SFX.fanfare(); } else if (up) FX.confetti(100);
    };
    if (done) { paint(); return; }
    // 전적은 한 방에 한 번만 (새로고침·다시 그려도 두 번 안 오름)
    rec = { n: me.n, g: me.g, w: (rec.w || 0) + (res === 'w' ? 1 : 0), l: (rec.l || 0) + (res === 'l' ? 1 : 0), d: (rec.d || 0) + (res === 'd' ? 1 : 0), p: before + gain, at: FBx.ts() };
    FBx.set('duel/rooms/' + code + '/recd/' + me.uid, true).then(function () { return FBx.set('duel/rec/' + me.uid, rec); }).catch(function () {}).then(paint);
  }

  return { home: home, quit: quitAll, gradeOf: gradeOf, GRADES: GRADES, _state: function () { return { code: code, room: room, rec: rec }; } };
})();
