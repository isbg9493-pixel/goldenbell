/**
 * 도전! 골든벨 — ⚔️ 1대1 대결 (practice.html, 2026-12-11 · 친구 목록·바로 알림 12-18 · 🔗 체크보드(MKL) 연결 12-18)
 *
 * 혼자 연습 화면에서 친구 한 명과 같은 문제 7개를 동시에 풀어 겨룬다. 선생님 없이 학생끼리 한다.
 *  - 만나는 길: ① 친구 목록에서 [대결 신청] → 상대 화면에 알림 창 → [받기]면 바로 시작
 *              ② 방 만들기 → 4자리 코드를 친구에게 알려 줌
 *  - 🔗 체크보드 연결(MKL 계정 = 체크보드 이름 + 비밀번호, 한 번 하면 이 기기가 기억):
 *      · 친구 목록이 **우리 반 명단 전체**가 된다 — 골든벨을 안 열어 둔 친구도 이름·등급·전적·점수·[대결 신청]
 *      · 신청은 체크보드 duelcall/{친구 sid} 에 적혀서(wonri-engine bank-client callSend), 친구가 **체크보드 학생 화면**에 있든
 *        골든벨 혼자 연습에 있든 알림 창이 뜬다. 체크보드에서 [받기] → 골든벨이 새 창으로 열려 ?duel=방코드 로 바로 들어옴
 *      · 연결 안 한 기기는 예전처럼: 혼자 연습을 열어 둔 친구만 목록에, 골든벨 안에서만 알림
 *  - 📚 문제 범위: 대결에 들어가면 범위부터 고른다(혼자 연습과 같은 칸). 신청한 사람(방 만든 사람)의 범위에서 7개, 쉬운 것부터.
 *    범위 글(rg)을 방·신청에 실어 대결 홈·대기 화면·알림 창(골든벨·체크보드)에 보여 준다
 *  - 점수: 맞히면 100점 + 빨리 낼수록 최대 50점. 7문제 합계가 높은 쪽이 이김(같으면 무승부)
 *  - 전적(승·패·무)과 등급: 이기면 +3, 비기면 +2, 져도 +1 (끝까지 한 것에 주는 점수) → 등급 GRADES
 *
 * Firebase (골든벨 — 보안 규칙 database.rules.json 의 "duel", 이번에 바뀌지 않음)
 *   duel/rec/{uid}      {n, g, w, l, d, p, at, hs?}           내 전적 — 내 것만 쓰기, 한 번에 한 판씩만 늘어남. hs = 체크보드 번호(sid, 연결했을 때)
 *   duel/lobby/{uid}    {n, g, st, w, l, d, p, at, hs?}       접속 중인 사람. st: lobby(대결 홈)|practice(혼자 연습)|duel(대결 중). 끊기면 지워짐
 *   duel/invite/{uid}   {from, n, g, w, l, d, p, code, at}    골든벨 안에서 보내는 대결 신청(연결 안 한 친구에게). INV_MS 지나면 무효
 *   duel/rooms/{코드}   {created, st: wait|play|done, host{uid,n,g,p}, guest{…}, qs[문제 7개], cur{i,startAt},
 *                        ans/{uid}/{i} {a, ok, pts}, left/{uid}, recd/{uid}, no: 'no'|'busy'(신청 거절)}
 * Firebase (체크보드 = MKL 허브, 규칙은 classcheck 저장소)
 *   duelcall/{받는 sid} {from, n, code, at, w, l, d, p, g?, st?: ok|no|busy}
 *
 * 문제는 방을 만든 쪽이 '혼자 연습'에서 고른 범위에서 뽑아 방에 통째로 넣는다(두 기기의 문제은행이 달라도 같은 문제).
 * 채점은 각자 기기가 한다 — 혼자 연습 문제는 원래 정답이 기기에 있으므로(연습용), 친구끼리 재미로 하는 대결이다.
 * 진행(다음 문제로 넘기기)은 방장이 하고, 방장이 멈추면 4초 뒤 상대가 대신 넘긴다. 한쪽이 나가면 남은 쪽이 이긴다.
 */
'use strict';
var Duel = (function () {
  var N_Q = 7, ROOM_OLD = 30 * 60000;
  var GRADES = [[0, '🌱', '새싹'], [10, '🥉', '도전자'], [30, '🥈', '실력자'], [60, '🥇', '고수'], [100, '💎', '달인'], [160, '👑', '골든벨 왕']];
  // 줄 세우기 순서: 대결 기다림 → 연습 중 → 체크보드로 알림(골든벨 밖) → 대결 중
  var ST = { lobby: ['🟢', '대결 기다리는 중', 0], practice: ['📚', '혼자 연습 중', 1], away: ['🔔', '체크보드로 알림이 가요', 2], duel: ['⚔️', '대결 중', 3] };
  var fast = function () { return window.__duelFast || 1; };            // 시험할 때 시간을 줄인다
  var CD = function () { return 3500 / fast(); }, RV = function () { return 3400 / fast(); };
  var INV_MS = function () { return 30000 / fast(); };                  // 대결 신청을 기다리는 시간
  var JOIN_MS = function () { return 90000 / fast(); };                 // 체크보드에서 [받기]를 누른 뒤 골든벨이 열려 들어오기까지 기다리는 시간
  var limitOf = function (q) { return (q.type === '단답' ? 25000 : 15000) / fast(); };
  var noop = function () {};

  var FBx = null, me = null, rec = null, code = '', room = null, offs = [], tick = 0;
  var lastKey = '', advT = 0, advFor = -1, sentFor = -1, finished = false;
  var view = '';            // '' 혼자 연습 · 'home' 대결 홈 · 'name' 이름 쓰기 · 'link' 체크보드 연결 · 'room' 대결 방
  var lobby = {}, recs = {}; // 접속 중인 사람 · 모든 전적(순위·목록용)
  var pendingJoin = '';      // 체크보드 알림에서 [받기]로 열렸을 때(?duel=코드) 들어갈 방

  function gradeOf(p) { var g = GRADES[0]; GRADES.forEach(function (x) { if ((p || 0) >= x[0]) g = x; }); return g; }
  function nextGrade(p) { for (var i = 0; i < GRADES.length; i++) if ((p || 0) < GRADES[i][0]) return GRADES[i]; return null; }
  function gradeHtml(p) { var g = gradeOf(p); return '<span class="du-grade">' + g[1] + ' ' + g[2] + '</span>'; }
  function recText(r) { r = r || {}; return (r.w || 0) + '승 ' + (r.l || 0) + '패' + (r.d ? ' ' + r.d + '무' : ''); }
  // 대결 화면은 가운데 넓은 판(.pr-play)에 — 대결 홈만 두 칸 배치(.du-home)라 wide 로 그대로
  function app(h, wide) { $('app').innerHTML = wide ? h : '<div class="pr-play">' + h + '</div>'; }
  function myName() { return String(store('gb_name') || '').trim().slice(0, 12); }
  function myG() { return window.PR && PR.set && PR.set.g === 'f' ? 'f' : 'm'; }
  function setMe() { me = { uid: FBx.uid, n: myName(), g: myG() }; }
  function stopRoom() { offs.forEach(function (f) { f(); }); offs = []; clearInterval(tick); tick = 0; clearTimeout(advT); advT = 0; advFor = -1; sentFor = -1; lastKey = ''; room = null; code = ''; finished = false; }
  function fail(e) {
    var perm = /permission/i.test(String((e && (e.code || e.message)) || e));
    app('<div class="pr-card pr-big"><h2>⚔️ 1대1 대결</h2><p>' + (perm ? '아직 대결을 할 수 없어요. 선생님이 골든벨 <b>보안 규칙</b>을 새로 게시하면 열려요.' : '인터넷 연결이 필요해요. 잠시 뒤 다시 해 보세요.') +
      '</p><div class="pr-row"><button class="btn" id="duBack">← 혼자 연습으로</button></div></div>');
    $('duBack').onclick = quitAll;
  }
  function quitAll() { stopRoom(); view = ''; presence('practice'); PR.home(); }

  /* ───────── 🔗 체크보드(MKL 허브) 연결 ─────────
     wonri-engine v1/bank-client.js 를 실행 중에 불러 체크보드를 '두 번째 Firebase 앱'으로 연다(이름 mkl-hub-gbp).
     이 기기가 체크보드에 학생으로 로그인돼 있으면(bind) 우리 반 명단·대결 알림을 쓴다. 로그인은 체크보드 이름 + 비밀번호(한 번). */
  var hub = null, hubSid = null, hubRoster = [], hubState = 'off', hubOff = null, hubP = null;   // off · wait · login · on · fail
  function hubCode() { return store('gb_mkl_code') || window.MKL_HUB || ''; }
  function hubAllowed() {
    if (window.__hubLib === false) return false;
    // 다른 학교 골든벨(?fb=… 로 연결)이 내 반 체크보드에 붙지 않게: 기본 연결이거나 이 기기에 허브 코드를 따로 넣었을 때만
    return !!hubCode() && (!FBx || !FBx.fbParam || !!store('gb_mkl_code'));
  }
  function hubLib() {
    if (window.__hubLib) return Promise.resolve(window.__hubLib);
    if (hubLib.p) return hubLib.p;
    var urls = [new URL('../wonri-engine/v1/bank-client.js', location.href).href, 'https://isbg9493-pixel.github.io/wonri-engine/v1/bank-client.js'];
    hubLib.p = (async function () { var last; for (var i = 0; i < urls.length; i++) { try { return await import(urls[i]); } catch (e) { last = e; } } throw last || new Error('ENGINE'); })();
    hubLib.p.catch(function () { hubLib.p = null; });
    return hubLib.p;
  }
  // 조용히 붙어 보기: 이 기기가 이미 체크보드에 로그인돼 있으면 'on', 아니면 'login'(연결하기 단추를 보여 줌)
  function hubBoot() {
    if (hubP) return hubP;
    if (!hubAllowed()) { hubState = 'off'; return Promise.resolve(); }
    hubState = 'wait';
    hubP = hubLib().then(function (L) {
      return L.connectHub(hubCode(), { name: 'mkl-hub-gbp', sdk: 'https://www.gstatic.com/firebasejs/10.14.1/' });
    }).then(function (H) {
      hub = H;
      return H.resume();
    }).then(function (sid) {
      if (sid) return hubOn(sid);
      hubState = 'login';
    }).catch(function (e) {
      console.warn('[duel] 체크보드에 붙지 못함(골든벨 안 대결은 그대로)', e);
      hubState = 'fail'; hubP = null;
    }).then(function () { if (view === 'home') drawHome(); });
    return hubP;
  }
  async function hubOn(sid) {
    hubSid = sid; hub.sid = sid;   // bank-client 의 신청 도구는 hub.sid 로 '나'를 안다(start() 로 장부까지 들을 필요는 없음)
    hubRoster = await hub.roster().catch(function () { return []; });
    var mine = hubRoster.filter(function (x) { return x.sid === sid; })[0];
    if (!mine) { hubState = 'login'; hubSid = null; hub.sid = null; return; }
    hubState = 'on';
    store('gb_name', String(mine.name).slice(0, 12));   // 대결 이름 = 체크보드 이름
    if (me) me.n = myName();
    if (hubOff) hubOff();
    hubOff = hub.onCall(onHubCall);
    presence(curSt);
  }
  async function hubLogout() {
    if (hubOff) { hubOff(); hubOff = null; }
    if (hub) await hub.logout().catch(noop);
    hubSid = null; hubState = 'login';
    if (FBx && me) FBx.remove('duel/lobby/' + me.uid).catch(noop);
    presence(curSt);
  }
  // 체크보드 연결 화면: 이름 고르기 → 비밀번호
  async function linkScreen() {
    view = 'link';
    app('<div class="pr-card pr-big"><p class="muted">우리 반 명단을 불러오는 중…</p></div>');
    if (!hub) await hubBoot();
    if (!hub) { toast('체크보드에 연결하지 못했어요. 인터넷을 확인해 주세요.'); return home(); }
    var list = await hub.roster().catch(function () { return []; });
    if (view !== 'link') return;
    if (!list.length) { toast('체크보드 명단이 비어 있어요.'); return home(); }
    app('<div class="pr-card"><h3>🔗 체크보드와 연결하기</h3><p class="muted" style="margin:0 0 10px">내 이름을 누르고 <b>체크보드 비밀번호</b>를 넣어 주세요. 한 번만 하면 이 기기가 기억해요.</p>' +
      '<div class="du-names">' + list.map(function (x) { return '<button class="btn" data-sid="' + esc(x.sid) + '">' + x.no + ' ' + esc(x.name) + '</button>'; }).join('') + '</div></div>' +
      '<div class="pr-row"><button class="btn ghost" id="duBack">← 대결 홈으로</button></div>');
    $('duBack').onclick = home;
    $('app').querySelectorAll('[data-sid]').forEach(function (b) { b.onclick = function () { pinScreen(list.filter(function (x) { return x.sid === b.dataset.sid; })[0]); }; });
  }
  async function pinScreen(st) {
    if (!(await hub.hasPin(st.sid))) {
      app('<div class="pr-card pr-big"><h3>' + esc(st.name) + ' 님</h3><p>아직 체크보드 비밀번호를 정하지 않았어요.<br><b>체크보드</b>에서 먼저 비밀번호를 정한 뒤 다시 와 주세요.</p>' +
        '<div class="pr-row"><button class="btn" id="duBack">← 이름 다시 고르기</button></div></div>');
      $('duBack').onclick = linkScreen; return;
    }
    app('<div class="pr-card"><h3>🔒 ' + st.no + ' ' + esc(st.name) + ' 님</h3><p class="muted">체크보드에서 쓰는 비밀번호 4자리</p>' +
      '<div class="pr-ans"><input id="duPin" type="password" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="● ● ● ●"><button class="btn gold" id="duPinOk">확인</button></div>' +
      '<div class="err" id="duErr" style="color:var(--bad);min-height:22px;margin-top:6px"></div></div>' +
      '<div class="pr-row"><button class="btn ghost" id="duBack">← 이름 다시 고르기</button></div>');
    $('duBack').onclick = linkScreen;
    var go = async function () {
      var v = $('duPin').value.replace(/\D/g, '');
      if (v.length !== 4) { $('duErr').textContent = '숫자 4자리를 넣어 주세요.'; return; }
      $('duPinOk').disabled = true;
      var ok = await hub.login(st.sid, v) && await hub.probe(st.sid);
      if (!ok) { $('duPinOk').disabled = false; $('duPin').value = ''; $('duErr').textContent = '비밀번호가 달라요. 다시 해 보세요.'; $('duPin').focus(); return; }
      await hubOn(st.sid);
      SFX.go && SFX.go(); toast('체크보드와 연결했어요! 이제 우리 반 친구 모두에게 대결을 신청할 수 있어요.');
      home();
    };
    $('duPinOk').onclick = go; $('duPin').onkeydown = function (e) { if (e.key === 'Enter') go(); };
    setTimeout(function () { $('duPin') && $('duPin').focus(); }, 50);
  }

  /* ───────── 접속 표시(친구 목록에 내가 보이게) · 대결 신청 알림 ─────────
     혼자 연습 화면을 여는 순간부터(이름을 정한 사람만) 목록에 올라가고, 신청은 어느 화면에 있든 알림 창으로 뜬다. */
  var booted = false, listening = false, discSet = false, curSt = 'practice';
  function boot() {
    if (booted) return; booted = true;
    // 체크보드 알림에서 [받기]로 열렸으면(?duel=코드) 그 방에 바로 들어간다 — 새로 고쳐도 다시 들어가지 않게 주소에서 지움
    try {
      var qp = new URLSearchParams(location.search), dc = (qp.get('duel') || '').replace(/\D/g, '');
      if (dc.length === 4) { pendingJoin = dc; qp.delete('duel'); history.replaceState(null, '', location.pathname + (qp.toString() ? '?' + qp : '') + location.hash); }
    } catch (e) {}
    // 아이패드는 한 번 눌러야 소리가 난다 → 아무 데나 처음 누를 때 소리를 깨워 둔다(알림 소리용)
    document.addEventListener('pointerdown', function u() { SFX.unlock && SFX.unlock(); document.removeEventListener('pointerdown', u); });
    if (pendingJoin) app('<div class="pr-card pr-big"><h2>⚔️ 대결방으로 가는 중…</h2><p class="muted">잠깐만 기다려 주세요.</p></div>');
    fbReady.then(function (FB) { FBx = FB; return FB.get('duel/rec/' + FB.uid); }).then(function (r) {
      if (!rec) rec = r || { w: 0, l: 0, d: 0, p: 0 };
      listen();
      if (myName() && !me) { setMe(); if (!view) presence('practice'); }
      // 체크보드 연결은 조용히(최대 6초 기다림 — 알림에서 왔으면 이름을 체크보드에서 가져오려고)
      var hb = hubBoot();
      if (pendingJoin) return Promise.race([hb, new Promise(function (res) { setTimeout(res, 6000); })]).then(function () { home(); });
    }).catch(function (e) {
      booted = false; console.warn('[duel] 대결 준비를 못 했어요(혼자 연습은 그대로)', e);
      if (pendingJoin) { pendingJoin = ''; toast('인터넷 연결이 필요해요. 잠시 뒤 다시 해 보세요.'); PR.home(); }
    });
  }
  function listen() {
    if (listening || !FBx) return; listening = true;
    FBx.on('duel/lobby', function (v) {
      lobby = v || {};
      if (view === 'home') drawHome();
      if ($('duOnline')) $('duOnline').textContent = onlineText();
    }, noop);
    FBx.on('duel/invite/' + FBx.uid, onInvite, noop);
    // 전적 모음(순위·목록의 친구 전적) — 대결이 끝날 때마다 목록이 바로 바뀌게 계속 듣는다(반 하나라 작음)
    FBx.on('duel/rec', function (v) { recs = v || {}; if (view === 'home') drawHome(); }, noop);
    // 인터넷이 끊겼다 다시 붙으면 '끊기면 지움'이 이미 실행됐으므로 다시 올린다
    if (FBx.onConnected) FBx.onConnected(function (c) { if (c && me) { discSet = false; presence(curSt); } });
  }
  function presence(st) {
    curSt = st || curSt;
    if (!FBx || !me || !myName()) return;
    me.g = myG(); me.n = myName();
    var lp = 'duel/lobby/' + me.uid;
    if (!discSet && FBx.onDisc) { discSet = true; FBx.onDisc(lp).remove(); }
    rec = rec || {};
    var v = { n: me.n, g: me.g, st: curSt, w: rec.w || 0, l: rec.l || 0, d: rec.d || 0, p: rec.p || 0, at: FBx.ts() };
    if (hubSid) v.hs = hubSid;
    FBx.set(lp, v).catch(noop);
  }
  function fresh(o) { var now = FBx ? FBx.now() : Date.now(); return o && o.n && now - (o.at || now) < 3 * 3600000; }
  function others() {
    return Object.keys(lobby).filter(function (u) { return (!me || u !== me.uid) && fresh(lobby[u]) && (!hubSid || lobby[u].hs !== hubSid); });
  }
  function onlineText() {
    var n = others().length;
    if (hubState === 'on' && hubRoster.length) return '👫 우리 반 친구 ' + Math.max(0, hubRoster.length - 1) + '명에게 대결을 신청할 수 있어요' + (n ? ' (지금 골든벨에 ' + n + '명)' : '');
    return n ? '👫 지금 친구 ' + n + '명이 들어와 있어요' : '';
  }

  // 알림 창: #app 밖(body)에 붙여서 연습 문제를 풀던 화면 위에도 뜬다. 골든벨 신청(duel/invite)·체크보드 신청(duelcall) 둘 다
  var pop = { el: null, t: 0, key: '', title: '' };
  function closePop() {
    clearInterval(pop.t); pop.t = 0;
    if (pop.el) { pop.el.remove(); pop.el = null; }
    if (pop.title) { document.title = pop.title; pop.title = ''; }
    pop.key = '';
  }
  function onInvite(v) {
    if (!v || !v.code) { if (/^gb:/.test(pop.key)) closePop(); return; }
    if (!me || !FBx) return;
    var invP = 'duel/invite/' + me.uid;
    if (FBx.now() - (v.at || 0) > INV_MS()) { FBx.remove(invP).catch(noop); if (/^gb:/.test(pop.key)) closePop(); return; }
    if (view === 'room') {   // 대결 중이면 '지금 대결 중'이라고 알려 주고 지운다
      FBx.set('duel/rooms/' + v.code + '/no', 'busy').catch(noop); FBx.remove(invP).catch(noop); return;
    }
    if (pop.key === 'gb:' + v.code) return;
    showPop(v, 'gb:' + v.code, FBx.now, {
      acc: function () { FBx.remove(invP).catch(noop); accept(v.code); },
      dec: function () { FBx.set('duel/rooms/' + v.code + '/no', 'no').catch(noop); FBx.remove(invP).catch(noop); },
      end: function () { FBx.remove(invP).catch(noop); }
    });
  }
  // 체크보드에서 온 신청 (duelcall/{내 sid}) — 체크보드 학생 화면에도 같은 알림이 뜨고, 어느 쪽에서 답해도 다른 쪽 창이 닫힌다
  function onHubCall(v) {
    var k = v && v.code ? 'hub:' + v.code + ':' + v.at : '';
    if (!v || !v.code || v.st) { if (/^hub:/.test(pop.key)) closePop(); return; }
    if (!me || !hub) return;
    if (hub.now() - (v.at || 0) > INV_MS()) { if (/^hub:/.test(pop.key)) closePop(); return; }
    if (view === 'room') { if (v.code !== code) hub.callAnswer('busy'); return; }
    if (pop.key === k) return;
    showPop(v, k, hub.now, {
      acc: function () { hub.callAnswer('ok'); accept(v.code); },
      dec: function () { hub.callAnswer('no'); },
      end: noop
    });
  }
  function showPop(v, key, nowFn, on) {
    closePop();
    var playing = !view && PR.playing && PR.playing();
    var el = document.createElement('div');
    el.id = 'duPop'; el.className = 'du-pop';
    el.innerHTML = '<div class="du-pop-box pop" role="alertdialog" aria-label="대결 신청">' +
      AV.svg({ g: v.g === 'f' ? 'f' : 'm', pose: 'cheer', face: 'happy', board: { kind: 'text', text: '대결!' } }) +
      '<h2>⚔️ 대결 신청이 왔어요!</h2>' +
      '<p class="du-pop-who"><b>' + esc(v.n || '친구') + '</b> 님</p>' +
      '<p class="du-pop-rec">' + gradeHtml(v.p) + ' <b>' + recText(v) + '</b> · ' + (v.p || 0) + '점</p>' +
      (v.rg ? '<p class="du-pop-rg">📚 문제: ' + esc(String(v.rg).slice(0, 40)) + ' · ' + N_Q + '문제</p>' : '') +
      (playing ? '<p class="muted" style="margin:4px 0">받으면 지금 풀던 연습은 끝나요.</p>' : '') +
      '<div class="pr-bar"><i id="duPopBar" style="width:100%"></i></div>' +
      '<div class="pr-row"><button class="btn gold" id="duAcc">⚔️ 받기</button><button class="btn ghost" id="duDec">다음에</button></div></div>';
    document.body.appendChild(el);
    pop.el = el; pop.key = key; pop.title = document.title; document.title = '⚔️ 대결 신청! — ' + pop.title;
    SFX.bell && SFX.bell(2);
    try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) {}
    pop.t = setInterval(function () {
      var left = INV_MS() - (nowFn() - (v.at || 0));
      if ($('duPopBar')) $('duPopBar').style.width = Math.max(0, left / INV_MS() * 100) + '%';
      if (left <= 0) { closePop(); on.end(); toast('대결 신청 시간이 지났어요.'); }
    }, 200);
    $('duAcc').onclick = function () { closePop(); on.acc(); };
    $('duDec').onclick = function () { closePop(); on.dec(); };
  }
  async function accept(c) {
    SFX.unlock && SFX.unlock();
    if (!view && PR.stop) PR.stop();   // 풀던 혼자 연습을 멈춘다(타이머가 남아 있으면 엉뚱한 화면을 건드림)
    if (!rec) rec = { w: 0, l: 0, d: 0, p: 0 };
    setMe();
    var joined = await joinRoom(c);
    if (!joined) home();
  }

  /* ───────── 📚 대결 문제 범위 (2026-12-18) ─────────
     문제는 '신청한 사람(방 만든 사람)'이 고른 범위에서 7개가 쉬운 것부터 나온다. 범위는 혼자 연습과 같은 칸(PR.set.subs)을 쓴다.
     대결에 들어가면 범위부터 고르고, 대결 홈·대기 화면·알림 창에 '어떤 문제가 나오는지'를 글로 보여 준다(rg). */
  function rangeInfo() {
    var G = PR.groups(), subs = PR.set.subs || {}, parts = [], units = 0, all = 0, q = 0;
    G.forEach(function (g) {
      var on = g.subs.filter(function (x) { return subs[x.key] !== false; });
      all += g.subs.length; units += on.length;
      on.forEach(function (x) { q += x.n; });
      if (!on.length) return;
      if (on.length === g.subs.length) parts.push(g.name + ' 전체');
      else on.forEach(function (x) { parts.push(PR.subLabel(x)); });
    });
    var text = !units ? '고른 범위 없음' : units === all ? '모든 과목·단원' : parts.length <= 2 ? parts.join(', ') : parts.slice(0, 2).join(', ') + ' 외 ' + (parts.length - 2) + '개';
    return { text: text.length > 40 ? text.slice(0, 39) + '…' : text, units: units, q: q };
  }
  function rangeScreen(next) {
    view = 'range';
    var draw = function () {
      var R = rangeInfo(), ok = R.q >= 3;
      app('<h1 class="pr-title">⚔️ 1대1 대결</h1>' +
        '<div class="pr-card"><h3>📚 먼저 대결 문제 범위를 골라요</h3>' +
        '<p class="muted" style="margin:0 0 10px">내가 대결을 <b>신청하거나 방을 만들면</b> 이 범위에서 <b>' + N_Q + '문제</b>가 쉬운 것부터 나와요.<br>친구에게 신청을 <b>받으면</b> 친구가 고른 범위로 해요. 과목을 누르면 단원이 펼쳐져요.</p>' +
        PR.rangeHtml() + '</div>' +
        '<div class="pr-card du-range-now"><b>📚 지금 범위</b> ' + esc(R.text) + ' <span class="muted">· 문제 ' + R.q + '개</span>' +
          (ok ? '' : '<br><span style="color:var(--bad)">문제가 3개 넘게 있어야 해요. 범위를 더 골라 주세요.</span>') + '</div>' +
        '<button class="btn gold pr-go" id="duRangeOk"' + (ok ? '' : ' disabled') + '>✅ 이 범위로 대결하러 가기</button>' +
        '<div class="pr-row"><button class="btn ghost" id="duBack">← 혼자 연습으로</button></div>');
      PR.rangeBind($('app'), draw);
      $('duRangeOk').onclick = function () { PR.save(); SFX.tick(); next(); };
      $('duBack').onclick = quitAll;
    };
    draw();
  }

  /* ───────── 대결 홈: 내 전적 · 문제 범위 · 친구 목록(대결 신청) · 코드로 만나기 · 순위 ───────── */
  // opt.range: 혼자 연습에서 처음 들어올 때 — 문제 범위부터 고르게 한다(대결이 끝나고 돌아올 때는 바로 홈)
  function home(opt) {
    if (opt && opt.range && !pendingJoin) { stopRoom(); closePop(); return rangeScreen(function () { home(); }); }
    stopRoom(); if (window.Bot) Bot.stop(); view = 'home';
    if (!pendingJoin) app('<div class="pr-card pr-big"><p class="muted">대결을 준비하는 중…</p></div>');
    fbReady.then(function (FB) {
      FBx = FB;
      return FB.get('duel/rec/' + FB.uid);
    }).then(function (r) {
      if (view !== 'home') return;
      rec = r || { w: 0, l: 0, d: 0, p: 0 };
      if (!myName()) return askName();
      setMe(); listen(); presence('lobby');
      if (pendingJoin) { var c = pendingJoin; pendingJoin = ''; return accept(c); }
      drawHome();
      if (hubState === 'off' && hubAllowed()) hubBoot();
    }).catch(fail);
  }
  function askName() {
    view = 'name';
    app('<div class="pr-card"><h3>⚔️ 대결에서 쓸 이름</h3><p class="muted">친구가 알아볼 수 있게 써 주세요 (예: 7 김하늘)</p>' +
      '<div class="pr-ans"><input id="duName" maxlength="12" placeholder="내 이름"><button class="btn gold" id="duNameOk">확인</button></div>' +
      (hubState === 'login' || hubState === 'off' && hubAllowed() ? '<p class="muted" style="margin:10px 0 0">체크보드를 쓰면 <button class="btn ghost du-small" id="duLink2">🔗 체크보드로 연결</button> 해도 돼요(이름이 저절로).</p>' : '') + '</div>' +
      '<div class="pr-row"><button class="btn ghost" id="duBack">← 혼자 연습으로</button></div>');
    var ok = function () { var v = $('duName').value.trim().replace(/\s+/g, ' ').slice(0, 12); if (!v) return $('duName').focus(); store('gb_name', v); home(); };
    $('duNameOk').onclick = ok; $('duName').onkeydown = function (e) { if (e.key === 'Enter') ok(); };
    if ($('duLink2')) $('duLink2').onclick = linkScreen;
    $('duBack').onclick = function () { pendingJoin = ''; quitAll(); };
  }
  // 한 친구의 전적: 체크보드 번호(hs)가 같은 전적 가운데 판이 가장 많은 것 (기기를 바꿔도 이어 보이게)
  function recOfSid(sid) {
    var best = null;
    var n = function (r) { return (r.w || 0) + (r.l || 0) + (r.d || 0); };
    Object.keys(recs).forEach(function (u) { var r = recs[u]; if (r && r.hs === sid && (!best || n(r) > n(best) || (n(r) === n(best) && (r.p || 0) > (best.p || 0)))) best = r; });
    return best;
  }
  function onlineOfSid(sid) {
    var best = null;
    Object.keys(lobby).forEach(function (u) { var o = lobby[u]; if (o && o.hs === sid && fresh(o) && (!best || (o.at || 0) > (best.at || 0))) best = Object.assign({ uid: u }, o); });
    return best;
  }
  function friendRow(o) {
    var st = ST[o.st] || ST.lobby, g = gradeOf(o.p), busy = o.st === 'duel', data = o.sid ? 'data-cs="' + esc(o.sid) + '"' : 'data-ch="' + esc(o.uid) + '"';
    return '<div class="du-row du-f' + (busy ? ' busy' : '') + (o.st === 'away' ? ' away' : '') + '">' +
      '<span class="du-av">' + AV.svg({ g: o.g === 'f' ? 'f' : 'm', pose: 'show', face: busy ? 'smile' : 'happy', board: { kind: 'text', text: g[1] } }) + '</span>' +
      '<div class="du-fi"><div class="du-who">' + (o.no ? '<span class="du-no">' + o.no + '</span> ' : '') + esc(o.n) + '</div>' +
        '<div class="du-fr"><span class="du-gchip">' + g[1] + ' ' + g[2] + '</span> <b>' + recText(o) + '</b> · ' + (o.p || 0) + '점</div>' +
        '<div class="du-st st-' + esc(o.st || 'lobby') + '">' + st[0] + ' ' + st[1] + '</div></div>' +
      '<button class="btn' + (busy ? ' ghost' : ' gold') + '" ' + data + (busy ? ' disabled' : '') + '>' + (busy ? '대결 중' : '⚔️ 대결 신청') + '</button></div>';
  }
  // 목록에 올릴 사람들: 체크보드 연결이면 우리 반 명단 전체(+ 연결 안 한 채 골든벨에 있는 친구), 아니면 골든벨에 들어와 있는 친구
  function friendList() {
    var sortF = function (a, b) {
      return (ST[a.st] || ST.lobby)[2] - (ST[b.st] || ST.lobby)[2] || (b.p || 0) - (a.p || 0) || (a.no || 99) - (b.no || 99) || String(a.n).localeCompare(String(b.n), 'ko', { numeric: true });
    };
    var loose = others().filter(function (u) { return !(hubState === 'on' && lobby[u].hs && hubRoster.some(function (x) { return x.sid === lobby[u].hs; })); })
      .map(function (u) { var o = lobby[u], r = recs[u] && (recs[u].w || recs[u].l || recs[u].d) ? recs[u] : o; return { uid: u, n: o.n, g: o.g, st: o.st || 'lobby', w: r.w || 0, l: r.l || 0, d: r.d || 0, p: r.p || 0 }; }).sort(sortF);
    if (hubState !== 'on') return { cls: [], loose: loose };
    var cls = hubRoster.filter(function (x) { return x.sid !== hubSid; }).map(function (x) {
      var on = onlineOfSid(x.sid), r = recOfSid(x.sid) || on || {};
      return { sid: x.sid, no: x.no, n: x.name, g: on ? on.g : (r.g || 'm'), st: on ? (on.st || 'lobby') : 'away', w: r.w || 0, l: r.l || 0, d: r.d || 0, p: r.p || 0 };
    }).sort(sortF);
    return { cls: cls, loose: loose };
  }
  function drawHome() {
    var keep = $('duCode') ? $('duCode').value : '', focus = document.activeElement && document.activeElement.id === 'duCode';
    var ng = nextGrade(rec.p), F = friendList(), RG = rangeInfo();
    var top = Object.keys(recs).map(function (u) { return Object.assign({ uid: u }, recs[u]); }).filter(function (x) { return (x.w || 0) + (x.l || 0) + (x.d || 0) > 0; })
      .sort(function (a, b) { return (b.p || 0) - (a.p || 0) || (b.w || 0) - (a.w || 0); }).slice(0, 10);
    var linkBox = hubState === 'on' ? '<p class="du-linked">🔗 체크보드와 연결됨 · <b>' + esc(me.n) + '</b> <button class="btn ghost du-small" id="duUnlink">연결 끊기</button></p>'
      : hubState === 'login' ? '<div class="du-link"><b>🔗 체크보드와 연결하면</b> 골든벨을 안 열어 둔 친구까지 <b>우리 반 모두</b>에게 대결을 신청할 수 있어요. 친구는 체크보드 화면에서 알림을 받아요.' +
          '<button class="btn gold pr-go" id="duLink">🔗 체크보드와 연결하기</button></div>'
      : hubState === 'wait' ? '<p class="muted du-tip">🔗 체크보드 확인 중…</p>' : '';
    var list = F.cls.length || F.loose.length
      ? (F.cls.length ? '<div class="du-list">' + F.cls.map(friendRow).join('') + '</div>' : '') +
        (F.loose.length ? (F.cls.length ? '<p class="muted du-tip">체크보드와 연결 안 한 채 골든벨에 있는 친구</p>' : '') + '<div class="du-list">' + F.loose.map(friendRow).join('') + '</div>' : '') +
        '<p class="muted du-tip">[대결 신청]을 누르면 친구 화면에 바로 알림이 떠요. 친구가 [받기]를 누르면 시작!</p>'
      : '<p class="muted">아직 아무도 없어요. 친구에게 "골든벨 혼자 연습"을 열어 달라고 해 보세요.</p>';
    app('<div class="du-home"><h1 class="pr-title du-a-title">⚔️ 1대1 대결</h1>' +
      '<div class="pr-card du-me du-a-me">' + AV.svg({ g: me.g, pose: 'show', face: 'smile', board: { kind: 'text', text: me.n.slice(0, 6) } }) +
        '<div><div class="du-rec">' + gradeHtml(rec.p) + ' <b>' + recText(rec) + '</b></div>' +
        '<div class="muted">대결 점수 ' + (rec.p || 0) + '점' + (ng ? ' · ' + ng[1] + ' ' + ng[2] + '까지 ' + (ng[0] - (rec.p || 0)) + '점' : ' · 최고 등급!') + '</div>' +
        (hubState === 'on' ? '' : '<button class="btn ghost du-small" id="duRename">이름 바꾸기</button>') + '</div></div>' +
      '<div class="pr-card du-range-now du-a-range"><b>📚 내 대결 문제</b> ' + esc(RG.text) + ' <span class="muted">· ' + N_Q + '문제 · 쉬운 것부터</span>' +
        '<button class="btn ghost du-small" id="duRange">범위 바꾸기</button>' +
        '<br><span class="muted" style="font-size:14px">내가 신청하거나 방을 만들면 이 범위로, 친구 신청을 받으면 친구 범위로 해요.</span></div>' +
      '<div class="pr-card du-a-friends"><h3>👫 친구와 만나기</h3>' + linkBox +
        '<h4 class="du-h4">👫 ' + (F.cls.length ? '우리 반 친구' : '친구 목록') + ' <span class="muted">' +
          (F.cls.length ? F.cls.length + '명 · 지금 골든벨 ' + F.cls.filter(function (x) { return x.st !== 'away'; }).length + '명' : F.loose.length + '명 접속 중') + '</span></h4>' + list + '</div>' +
        '<div class="pr-card du-a-code"><h3>🔢 코드로 만나기</h3>' +
        '<p class="muted" style="margin:0 0 10px">방을 만들어 코드를 알려 주거나, 친구가 알려 준 코드를 넣어요. 1대1·여럿이 방 모두 같은 칸에 넣어요.</p>' +
        '<button class="btn pr-go" id="duMake">🚪 1대1 방 만들기</button>' +
        '<div class="pa-make"><b>👥 여럿이 (' + Party.MIN + '~' + Party.MAX + '명)</b>' +
          '<button class="btn" data-party="all">🏃 개인전 방<small>같은 문제를 다 같이</small></button>' +
          '<button class="btn" data-party="cup">🏆 토너먼트 방<small>1대1로 올라가기 · 관전</small></button></div>' +
        (window.Bot ? Bot.homeHtml() : '') +
        '<div class="pr-ans" style="margin-top:10px"><input id="duCode" inputmode="numeric" maxlength="4" placeholder="방 코드 4자리"><button class="btn" id="duJoin">들어가기</button></div>' +
        '<div class="err" id="duErr" style="color:var(--bad);min-height:22px;margin-top:6px"></div></div>' +
      (top.length ? '<div class="pr-card du-a-top"><h3>🏆 우리 반 대결 순위</h3><ol class="du-top">' + top.map(function (x) { return '<li class="' + (x.uid === me.uid ? 'me' : '') + '"><span>' + gradeOf(x.p)[1] + ' ' + esc(x.n || '?') + '</span><span class="muted">' + recText(x) + ' · ' + (x.p || 0) + '점</span></li>'; }).join('') + '</ol></div>' : '') +
      '<div class="pr-row du-a-back"><button class="btn ghost" id="duBack">← 혼자 연습으로</button></div></div>', true);
    if (keep) $('duCode').value = keep; if (focus) $('duCode').focus();
    $('duBack').onclick = quitAll;
    if ($('duRename')) $('duRename').onclick = function () { store('gb_name', ''); if (FBx && me) FBx.remove('duel/lobby/' + me.uid).catch(noop); me = null; askName(); };
    if ($('duLink')) $('duLink').onclick = linkScreen;
    $('duRange').onclick = function () { rangeScreen(function () { home(); }); };
    if ($('duUnlink')) $('duUnlink').onclick = async function () {
      if (!(await AK.confirm('체크보드 연결을 끊을까요?\n다시 연결할 때 체크보드 비밀번호가 필요해요.'))) return;
      await hubLogout(); drawHome();
    };
    $('duMake').onclick = function () { makeRoom(null); };
    $('app').querySelectorAll('[data-bot]').forEach(function (b) { b.onclick = function () { Bot.start(b.dataset.bot); }; });
    $('app').querySelectorAll('[data-party]').forEach(function (b) { b.onclick = function () { Party.make(b.dataset.party); }; });
    $('duJoin').onclick = function () { joinRoom($('duCode').value); };
    $('duCode').onkeydown = function (e) { if (e.key === 'Enter') joinRoom($('duCode').value); };
    $('app').querySelectorAll('[data-ch]').forEach(function (b) { b.onclick = function () { makeRoom(b.dataset.ch); }; });
    $('app').querySelectorAll('[data-cs]').forEach(function (b) { b.onclick = function () { makeRoom(null, b.dataset.cs); }; });
  }

  /* ───────── 방 만들기 · 들어가기 ───────── */
  // n 개(기본 7) — 👥 토너먼트는 경기마다 다른 문제가 필요해서 더 많이 뽑는다(모자라면 돌려 씀)
  function pickQs(n) {
    var pool = PR.pool().slice(), DPT = { 하: 1, 중: 2, 상: 3 };
    for (var i = pool.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    return pool.slice(0, n || N_Q).sort(function (a, b) { return (DPT[a.diff] || 2) - (DPT[b.diff] || 2); }).map(function (q) {
      return { type: q.type, q: q.q, ch: q.type === '객관식' ? q.ch : [], a: q.a, alts: q.alts || [], exp: q.exp || '', diff: q.diff, img: q.img || '', subj: q.subj || '', sub: q.sub || '' };
    });
  }
  function normQ(q) { return Object.assign({}, q, { ch: arr(q.ch).concat(['', '', '', '']).slice(0, 4), alts: arr(q.alts) }); }
  // inviteUid = 골든벨 안의 친구(duel/invite) · toSid = 체크보드 명단의 친구(duelcall)
  async function makeRoom(inviteUid, toSid) {
    SFX.unlock();
    if (inviteUid && lobby[inviteUid] && lobby[inviteUid].st === 'duel') return toast('그 친구는 지금 대결 중이에요. 조금 뒤에 신청해 주세요.');
    if (toSid) { var on = onlineOfSid(toSid); if (on && on.st === 'duel') return toast('그 친구는 지금 대결 중이에요. 조금 뒤에 신청해 주세요.'); }
    var qs = pickQs(), rg = rangeInfo().text;
    if (qs.length < 3) return toast('문제 범위를 더 골라 주세요 (문제가 3개는 있어야 해요)');
    try {
      var c = '';
      for (var k = 0; k < 8 && !c; k++) {
        var t = String(1000 + Math.floor(Math.random() * 9000)), old = await FBx.get('duel/rooms/' + t);
        if (!old || old.st === 'done' || FBx.now() - (old.created || 0) > ROOM_OLD) c = t;
      }
      if (!c) return toast('방을 만들지 못했어요. 다시 눌러 주세요.');
      await FBx.set('duel/rooms/' + c, { created: FBx.ts(), st: 'wait', host: { uid: me.uid, n: me.n, g: me.g, p: rec.p || 0 }, qs: qs, rg: rg });
      if (inviteUid) await FBx.set('duel/invite/' + inviteUid, { from: me.uid, n: me.n, g: me.g, w: rec.w || 0, l: rec.l || 0, d: rec.d || 0, p: rec.p || 0, code: c, rg: rg, at: FBx.ts() });
      if (toSid) {
        var sent = hub && await hub.callSend(toSid, { n: me.n, g: me.g, code: c, rg: rg, w: rec.w, l: rec.l, d: rec.d, p: rec.p });
        if (!sent) { toast('알림을 못 보냈어요. 방 코드를 친구에게 직접 알려 주세요.'); toSid = null; }
      }
      enter(c, inviteUid, toSid);
    } catch (e) { fail(e); }
  }
  // 들어가면 true, 못 들어가면 안내를 띄우고 false
  async function joinRoom(v) {
    SFX.unlock();
    var c = String(v || '').replace(/[^0-9]/g, ''), err = function (m) { if ($('duErr')) $('duErr').textContent = m; else toast(m); return false; };
    if (c.length !== 4) return err('방 코드 4자리를 써 주세요.');
    try {
      var r = await FBx.get('duel/rooms/' + c);
      if (!r && window.Party) { var pj = await Party.join(c); if (pj === true) return true; if (pj) return err(pj === 'full' ? '방이 꽉 찼어요.' : '이미 시작한 방이에요.'); }
      if (!r || r.st !== 'wait' || FBx.now() - (r.created || 0) > ROOM_OLD) return err('그런 방이 없거나 이미 시작했어요. 코드를 확인해 주세요.');
      if (r.host && r.host.uid === me.uid) { enter(c); return true; }
      if (r.guest && r.guest.uid !== me.uid) return err('이미 다른 친구가 들어간 방이에요.');
      await FBx.set('duel/rooms/' + c + '/guest', { uid: me.uid, n: me.n, g: me.g, p: rec.p || 0 });
      enter(c); return true;
    } catch (e) { fail(e); return true; }
  }
  var hubWatch = null;
  function stopHubWatch() { if (hubWatch) { hubWatch(); hubWatch = null; } }
  function enter(c, invited, toSid) {
    stopRoom(); closePop(); stopHubWatch();
    view = 'room'; presence('duel');
    code = c; enter.invited = invited || ''; enter.toSid = toSid || ''; enter.invAt = FBx.now(); enter.ok = false; enter.okAt = 0;
    var who = toSid ? hubRoster.filter(function (x) { return x.sid === toSid; })[0] : null;
    enter.invN = invited && lobby[invited] ? lobby[invited].n : who ? who.name : '';
    if (toSid && hub) hubWatch = hub.watchCall(toSid, onCallAnswer);
    if (FBx.onDisc) FBx.onDisc('duel/rooms/' + c + '/left/' + me.uid).set(true);
    offs.push(FBx.on('duel/rooms/' + c, onRoom, fail));
    tick = setInterval(step, 200);
  }
  // 체크보드로 보낸 신청의 답: ok = 받았어요(골든벨이 열리는 중) · no = 다음에 · busy = 다른 대결 중
  function onCallAnswer(v) {
    if (!code || !room || room.st !== 'wait' || role() !== 'host') return;
    if (!v || v.code !== code) return;   // 지워졌거나 다른 신청(내가 새로 보냄) — 기다림은 그대로
    if (v.st === 'ok' && !enter.ok) { enter.ok = true; enter.okAt = FBx.now(); lastKey = ''; drawWait(); return; }
    if (v.st === 'no' || v.st === 'busy') {
      toast(v.st === 'busy' ? (enter.invN || '친구') + ' 님은 지금 다른 대결 중이에요.' : (enter.invN || '친구') + ' 님이 "다음에"를 눌렀어요.');
      leave();
    }
  }
  function role() { return room && room.host && room.host.uid === me.uid ? 'host' : 'guest'; }
  function opp() { return room ? (role() === 'host' ? room.guest : room.host) : null; }
  function ansOf(uid, i) { return room && room.ans && room.ans[uid] ? room.ans[uid][i] : null; }
  function totals() {
    var t = {}; [room.host, room.guest].forEach(function (p) { if (!p) return; var a = (room.ans || {})[p.uid] || {}; t[p.uid] = Object.keys(a).reduce(function (s, k) { return s + ((a[k] && a[k].pts) || 0); }, 0); });
    return t;
  }
  // 보낸 체크보드 신청 지우기(시작했거나 그만둠) — 내가 보낸 것만 지워진다
  function cancelCall() { stopHubWatch(); if (enter.toSid && hub) { hub.callCancel(enter.toSid).catch(noop); enter.toSid = ''; } }
  function leave() {
    var c = code, r = room, wasHost = r && role() === 'host';
    cancelCall();
    stopRoom();
    if (c && FBx) {
      if (wasHost && (!r || r.st !== 'play')) { FBx.remove('duel/rooms/' + c).catch(noop); if (enter.invited) FBx.remove('duel/invite/' + enter.invited).catch(noop); }
      else FBx.set('duel/rooms/' + c + '/left/' + me.uid, true).catch(noop);
    }
    home();
  }

  /* ───────── 방 상태가 바뀔 때 ───────── */
  function onRoom(r) {
    if (!code) return;
    if (!r) { if (!finished) { toast('방이 닫혔어요.'); cancelCall(); stopRoom(); home(); } return; }
    room = r; room.qs = arr(r.qs).map(normQ);
    var o = opp();
    if (r.st === 'wait') {
      if (o && r.left && r.left[o.uid]) { if (role() === 'host') FBx.update('duel/rooms/' + code, { guest: null, left: null }).catch(noop); else { toast('방을 만든 친구가 나갔어요.'); leave(); } return; }
      if (role() === 'host' && r.guest) { cancelCall(); FBx.update('duel/rooms/' + code, { st: 'play', cur: { i: 0, startAt: FBx.now() + CD() } }).catch(fail); return; }
      // 신청받은 친구가 [다음에]를 눌렀거나 대결 중이었음 (골든벨 안 신청)
      if (role() === 'host' && r.no && enter.invited) {
        toast(r.no === 'busy' ? (enter.invN || '친구') + ' 님은 지금 다른 대결 중이에요.' : (enter.invN || '친구') + ' 님이 "다음에"를 눌렀어요.');
        leave(); return;
      }
      drawWait(); return;
    }
    if (enter.toSid) cancelCall();
    if (r.st === 'play' && o && r.left && r.left[o.uid]) { FBx.update('duel/rooms/' + code, { st: 'done', forfeit: o.uid }).catch(noop); return; }
    if (r.st === 'done') { drawDone(); return; }
    step();
  }
  function drawWait() {
    var key = 'wait:' + (room.guest ? 1 : 0) + ':' + (enter.ok ? 1 : 0); if (key === lastKey) return; lastKey = key;
    var host = role() === 'host', inv = host && (enter.invited || enter.toSid);
    var codeBox = '<div class="du-code' + (inv ? ' small' : '') + '">' + code.split('').map(function (d) { return '<span>' + d + '</span>'; }).join('') + '</div>';
    var rgLine = room.rg ? '<p class="du-pop-rg">📚 문제: ' + esc(String(room.rg)) + ' · ' + (room.qs || []).length + '문제</p>' : '';
    app('<div class="pr-card pr-big">' +
      (inv ? '<h2>⚔️ ' + esc(enter.invN || '친구') + ' 님에게<br>대결을 신청했어요</h2>' +
          (enter.ok ? '<p class="du-waiting">👍 친구가 받았어요! 골든벨로 들어오는 중…</p>'
            : '<p class="du-waiting">' + (enter.toSid ? '친구 화면(체크보드·골든벨)에 알림이 떴어요.' : '친구 화면에 알림이 떴어요.') + ' 받으면 바로 시작해요!</p>') +
          '<div class="pr-bar"><i id="duWaitBar" style="width:100%"></i></div><p class="muted"><b id="duWaitS">' + Math.ceil((enter.ok ? JOIN_MS() : INV_MS()) * fast() / 1000) + '</b>초 기다려요 · 이 코드로 들어와도 돼요</p>' + codeBox
        : host ? '<h2>친구에게 이 코드를 알려 주세요</h2>' + codeBox + '<p class="muted">친구는 "1대1 대결 → 🔢 코드로 만나기"에 이 숫자를 넣으면 돼요.</p>'
        : '<h2>곧 시작해요!</h2><p class="muted">' + esc(room.host.n) + ' 님의 방이에요.</p>') + rgLine +
      '<div class="pr-row"><button class="btn ghost" id="duLeave">' + (inv ? '신청 취소' : '나가기') + '</button></div></div>');
    $('duLeave').onclick = leave;
  }
  // 신청을 보내고 기다리는 동안: 남은 시간 표시, 시간이 지나면 취소. 친구가 받았으면(체크보드 → 골든벨 여는 중) 더 오래 기다림
  function waitTick() {
    if (role() !== 'host' || !(enter.invited || enter.toSid) || room.guest) return;
    var lim = enter.ok ? JOIN_MS() : INV_MS(), from = enter.ok ? enter.okAt : enter.invAt, left = lim - (FBx.now() - from);
    if ($('duWaitBar')) $('duWaitBar').style.width = Math.max(0, left / lim * 100) + '%';
    if ($('duWaitS')) $('duWaitS').textContent = Math.max(0, Math.ceil(left * fast() / 1000));
    if (left <= 0) { toast((enter.invN || '친구') + (enter.ok ? ' 님이 아직 못 들어왔어요. 방 코드를 알려 주거나 다시 신청해 주세요.' : ' 님이 답하지 않았어요. 다시 신청하거나 코드를 알려 주세요.')); leave(); }
  }

  /* ───────── 문제 풀기: 0.2초마다 지금 무엇을 보여 줄지 정한다 ───────── */
  function step() {
    if (room && room.st === 'wait') return waitTick();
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
          FBx.update('duel/rooms/' + code, i + 1 < room.qs.length ? { cur: { i: i + 1, startAt: FBx.now() + CD() } } : { st: 'done' }).catch(noop);
        }, RV() + (role() === 'host' ? 0 : 4000 / fast()));
      }
      return;
    }
    draw('q:' + i + ':' + (mine ? 1 : 0) + ':' + (his ? 1 : 0), function () { drawQ(i, mine, his); });
    var bar = $('duBar'); if (bar) bar.style.width = Math.max(0, Math.min(100, (end - now) / (end - start) * 100)) + '%';
    // 상대가 끝까지 답을 못 올리는 경우(연결 문제): 마감 3초 뒤 상대 몫을 '못 냄'으로 보고 진행
    if (mine && !his && o && now > end + 3000 / fast() && !step.ghost) { step.ghost = i + 1; FBx.set('duel/rooms/' + code + '/ans/' + o.uid + '/' + i, { a: '', ok: false, pts: 0, ghost: true }).catch(noop); }
    if (step.ghost && step.ghost !== i + 1) step.ghost = 0;
  }
  function draw(key, fn) { if (key === lastKey) return; lastKey = key; fn(); }
  function scoreBar() {
    var t = totals(), o = opp() || { n: '?', uid: '' };
    return '<div class="du-score"><span class="me">' + esc(me.n) + ' <b>' + (t[me.uid] || 0) + '</b></span><span class="vs">VS</span><span><b>' + (t[o.uid] || 0) + '</b> ' + esc(o.n) + '</span></div>';
  }
  function drawCount(i, n) {
    app(scoreBar() + '<div class="pr-card pr-big"><p class="muted">' + (i + 1) + ' / ' + room.qs.length + ' 번째 문제</p><div class="du-count pop">' + Math.max(1, n) + '</div>' +
      (i === 0 && room.rg ? '<p class="du-pop-rg">📚 ' + esc(String(room.rg)) + '</p>' : '') + '</div>');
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
      $('duBack').onclick = function () { var c = code, h = role() === 'host'; stopRoom(); if (h) FBx.remove('duel/rooms/' + c).catch(noop); quitAll(); };
      if (res === 'w') { FX.confetti(180); SFX.fanfare && SFX.fanfare(); } else if (up) FX.confetti(100);
    };
    if (done) { paint(); return; }
    // 전적은 한 방에 한 번만 (새로고침·다시 그려도 두 번 안 오름). 체크보드와 연결했으면 번호(hs)도 남겨 우리 반 목록에서 찾게 한다
    rec = { n: me.n, g: me.g, w: (rec.w || 0) + (res === 'w' ? 1 : 0), l: (rec.l || 0) + (res === 'l' ? 1 : 0), d: (rec.d || 0) + (res === 'd' ? 1 : 0), p: before + gain, at: FBx.ts() };
    if (hubSid) rec.hs = hubSid;
    FBx.set('duel/rooms/' + code + '/recd/' + me.uid, true).then(function () { return FBx.set('duel/rec/' + me.uid, rec); }).catch(noop).then(paint);
  }

  // 👥 여럿이 대결(party.js)이 쓰는 것
  function ctx() {
    return { FB: FBx, me: me, rec: rec, rangeInfo: rangeInfo, pickQs: pickQs, normQ: normQ, gradeOf: gradeOf, gradeHtml: gradeHtml, recText: recText,
      setView: function (v) { stopRoom(); closePop(); view = v; }, presence: presence, home: function () { home(); }, setRec: function (r) { rec = r; } };
  }
  return { home: home, ctx: ctx, quit: quitAll, boot: boot, online: onlineText, busy: function () { return !!view || !!pendingJoin; },
    gradeOf: gradeOf, GRADES: GRADES, _state: function () { return { code: code, room: room, rec: rec, view: view, hubState: hubState, hubSid: hubSid }; } };
})();
