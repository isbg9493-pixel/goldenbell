/**
 * 도전! 골든벨 — 👥 여럿이 대결 (혼자 연습 → 대결 홈, 2026-12-18)
 *
 * 학생들이 "1대1 말고 여러 명도!" 해서 만든 두 가지. 방 하나에 3~8명, 방을 만든 사람의 📚 문제 범위로.
 *  - 🏃 개인전(mode 'all'): 모두 같은 문제 7개를 동시에 푼다. 맞히면 100점 + 빨리 낼수록 최대 50점, 합계로 순위.
 *  - 🏆 토너먼트(mode 'cup'): 대진표를 섞어 1대1로 한 판씩(5문제) 붙고 이긴 사람이 올라간다.
 *      내 차례가 아니면 지금 경기를 '관전'한다(문제·누가 냈는지·정답 공개를 같이 봄). 사람이 홀수면 부전승.
 *      5문제 뒤 점수가 같으면 한 문제씩 더(최대 3번), 그래도 같으면 먼저 들어온 사람이 올라간다.
 *  - 전적·등급(duel/rec, 1대1과 같은 것): 개인전 1등·토너먼트 우승 = 승(+3), 공동 1등 = 무(+2), 나머지는 끝까지 한 것 = 패(+1)
 *
 * Firebase (database.rules.json 의 duel/party — 1대1 방(duel/rooms)과 같은 느슨한 규칙: 방 사람만 쓰기, 기다리는 방은 들어가기)
 *   duel/party/{코드}  {created, st: wait|play|done, mode: all|cup, host: uid, rg, qs[], players/{uid}{n,g,p,o(들어온 순서)},
 *                       left/{uid}, cur{i,startAt} (개인전) | cur{k,i,startAt,a,b} (토너먼트 k번째 경기),
 *                       ans/{uid}/{i} (개인전) | ans/k{k}/{uid}/{i} (토너먼트), seeds[], win{k: uid}, recd/{uid}}
 * 진행(다음 문제·다음 경기로 넘기기)은 '진행 담당' = 남아 있는 사람 중 먼저 들어온 사람(보통 방장). 멈추면 다른 사람이 4초 뒤 대신.
 * 채점은 1대1과 같이 각자 기기가 한다(재미용 대결).
 */
'use strict';
var Party = (function () {
  var N_ALL = 7, N_CUP = 5, MAX = 8, MIN = 3, ROOM_OLD = 30 * 60000, EXTRA = 3;
  var fast = function () { return window.__duelFast || 1; };
  var CD = function () { return 3500 / fast(); }, RV = function () { return 3400 / fast(); };
  var limitOf = function (q) { return (q.type === '단답' ? 25000 : 15000) / fast(); };
  var noop = function () {};
  var MODE = { all: ['🏃', '개인전', '모두 같은 문제 ' + N_ALL + '개를 동시에 풀어요. 점수가 가장 높은 사람이 1등!'],
    cup: ['🏆', '토너먼트', '1대1로 ' + N_CUP + '문제씩 붙고 이긴 사람이 올라가요. 내 차례가 아니면 관전해요.'] };

  var C = null, FBx = null, me = null, code = '', room = null, off = null, tick = 0, lastKey = '', advT = 0, advKey = '', sentKey = '', finished = false, ghostKey = '';

  function app(h) { $('app').innerHTML = '<div class="pr-play">' + h + '</div>'; }
  function ctx() { C = Duel.ctx(); FBx = C.FB; me = C.me; return C; }
  function stop() { if (off) off(); off = null; clearInterval(tick); tick = 0; clearTimeout(advT); advT = 0; advKey = ''; sentKey = ''; lastKey = ''; ghostKey = ''; onceKey = ''; room = null; code = ''; finished = false; }
  function fail(e) {
    var perm = /permission/i.test(String((e && (e.code || e.message)) || e));
    stop();
    app('<div class="pr-card pr-big"><h2>👥 여럿이 대결</h2><p>' + (perm ? '아직 여럿이 대결을 할 수 없어요. 선생님이 골든벨 <b>보안 규칙</b>을 새로 게시하면 열려요.' : '인터넷 연결이 필요해요. 잠시 뒤 다시 해 보세요.') +
      '</p><div class="pr-row"><button class="btn" id="paBack">← 대결 홈으로</button></div></div>');
    $('paBack').onclick = function () { C.home(); };
  }

  /* ───────── 사람·순서 ───────── */
  function players() { var P = (room && room.players) || {}; return Object.keys(P).map(function (u) { return Object.assign({ uid: u }, P[u]); }).sort(function (a, b) { return (a.o || 0) - (b.o || 0); }); }
  function gone(uid) { return !!(room && room.left && room.left[uid]); }
  function active() { return players().filter(function (p) { return !gone(p.uid); }); }
  function pOf(uid) { return (room && room.players && room.players[uid]) ? Object.assign({ uid: uid }, room.players[uid]) : { uid: uid, n: '?', g: 'm' }; }
  function lead() { var a = active(); return a.length ? a[0].uid : ''; }            // 진행 담당
  function amLead() { return lead() === me.uid; }

  /* ───────── 방 만들기 · 들어가기 ───────── */
  async function make(mode) {
    ctx(); SFX.unlock && SFX.unlock();
    var R = C.rangeInfo();
    if (R.q < 3) return toast('문제 범위를 더 골라 주세요 (문제가 3개는 있어야 해요)');
    var qs = C.pickQs(mode === 'cup' ? N_CUP * MAX + EXTRA * MAX : N_ALL);
    try {
      var c = '';
      for (var k = 0; k < 10 && !c; k++) {
        var t = String(1000 + Math.floor(Math.random() * 9000));
        var a = await FBx.get('duel/party/' + t), b = await FBx.get('duel/rooms/' + t);
        var free = function (o) { return !o || o.st === 'done' || FBx.now() - (o.created || 0) > ROOM_OLD; };
        if (free(a) && free(b)) c = t;
      }
      if (!c) return toast('방을 만들지 못했어요. 다시 눌러 주세요.');
      var pl = {}; pl[me.uid] = { n: me.n, g: me.g, p: (C.rec && C.rec.p) || 0, o: FBx.now() };
      await FBx.set('duel/party/' + c, { created: FBx.ts(), st: 'wait', mode: mode, host: me.uid, rg: R.text, qs: qs, players: pl });
      enter(c);
    } catch (e) { fail(e); }
  }
  // 1대1 [들어가기] 가 duel/rooms 에 없는 코드면 여기로 온다 — 들어가면 true
  async function join(c) {
    ctx();
    var r = await FBx.get('duel/party/' + c);
    if (!r || FBx.now() - (r.created || 0) > ROOM_OLD || r.st === 'done') return false;
    if (r.players && r.players[me.uid] && !(r.left && r.left[me.uid])) { enter(c); return true; }
    if (r.st !== 'wait') { toast('이미 시작한 방이에요.'); return 'started'; }
    if (Object.keys(r.players || {}).length >= MAX) { toast('방이 꽉 찼어요 (' + MAX + '명).'); return 'full'; }
    await FBx.set('duel/party/' + c + '/players/' + me.uid, { n: me.n, g: me.g, p: (C.rec && C.rec.p) || 0, o: FBx.now() });
    enter(c); return true;
  }
  function enter(c) {
    stop(); code = c; C.setView('room'); C.presence('duel');
    if (FBx.onDisc) FBx.onDisc('duel/party/' + c + '/left/' + me.uid).set(true);
    off = FBx.on('duel/party/' + c, onRoom, fail);
    tick = setInterval(step, 200);
  }
  function leave(toHome) {
    var c = code, r = room, alone = r && r.st === 'wait' && active().length <= 1;
    stop();
    if (c && FBx) {
      if (r && r.st === 'wait' && !alone) FBx.remove('duel/party/' + c + '/players/' + me.uid).catch(noop);   // 시작 전에는 자리만 빼기
      else if (alone) FBx.remove('duel/party/' + c).catch(noop);
      else FBx.set('duel/party/' + c + '/left/' + me.uid, true).catch(noop);
    }
    if (FBx && FBx.onDisc) try { FBx.onDisc('duel/party/' + c + '/left/' + me.uid).cancel(); } catch (e) { }
    if (toHome !== false) C.home();
  }

  /* ───────── 방이 바뀔 때 ───────── */
  function onRoom(r) {
    if (!code) return;
    if (!r) { if (!finished) { toast('방이 닫혔어요.'); stop(); C.home(); } return; }
    room = r; room.qs = arr(r.qs).map(C.normQ);
    if (r.st === 'wait') { drawWait(); return; }
    if (r.st === 'done') { drawDone(); return; }
    step();
  }
  function drawWait() {
    var P = players(), key = 'wait:' + P.map(function (p) { return p.uid + (gone(p.uid) ? 'x' : ''); }).join(','); if (key === lastKey) return; lastKey = key;
    var M = MODE[room.mode] || MODE.all, host = amLead(), n = active().length, can = n >= MIN;
    app('<div class="pr-card pr-big"><h2>' + M[0] + ' ' + M[1] + ' 방</h2><p class="muted">' + M[2] + '</p>' +
      '<div class="du-code">' + code.split('').map(function (d) { return '<span>' + d + '</span>'; }).join('') + '</div>' +
      '<p class="muted">친구는 <b>대결 홈 → 코드로 만나기</b>에 이 숫자를 넣으면 들어와요. (' + MIN + '~' + MAX + '명)</p>' +
      (room.rg ? '<p class="du-pop-rg">📚 문제: ' + esc(room.rg) + '</p>' : '') +
      '<div class="pa-ppl">' + active().map(function (p) { return '<div class="pa-p' + (p.uid === me.uid ? ' me' : '') + '">' + AV.svg({ g: p.g === 'f' ? 'f' : 'm', pose: 'show', face: 'happy', board: { kind: 'text', text: C.gradeOf(p.p)[1] } }) + '<span>' + esc(p.n) + (p.uid === lead() ? ' 👑' : '') + '</span></div>'; }).join('') + '</div>' +
      '<p><b>' + n + '명</b> 들어왔어요' + (can ? '' : ' · ' + (MIN - n) + '명 더 있어야 시작할 수 있어요') + '</p>' +
      '<div class="pr-row">' + (host ? '<button class="btn gold" id="paStart"' + (can ? '' : ' disabled') + '>▶ 시작하기</button>' : '<span class="muted">방장이 시작하면 바로 시작해요</span>') +
      '<button class="btn ghost" id="paLeave">나가기</button></div></div>');
    if ($('paStart')) $('paStart').onclick = start;
    $('paLeave').onclick = function () { leave(); };
  }
  async function start() {
    var a = active(); if (a.length < MIN) return;
    var up = { st: 'play' };
    // 들어오기만 하고 나간 사람은 명단에서 뺀다(시작 전)
    players().forEach(function (p) { if (gone(p.uid)) up['players/' + p.uid] = null; });
    if (room.mode === 'cup') {
      var s = a.map(function (p) { return p.uid; });
      for (var i = s.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = s[i]; s[i] = s[j]; s[j] = t; }
      var size = s.length <= 4 ? 4 : 8;
      // 부전승이 한쪽에 몰리지 않게: 빈자리를 짝마다 하나씩
      var seeds = new Array(size).fill(''), half = size / 2;
      s.forEach(function (u, k) { if (k < half) seeds[k * 2] = u; else seeds[(k - half) * 2 + 1] = u; });
      up.seeds = seeds; up.win = null;
      var m = nextMatch(seeds, {});
      up.cur = m ? { k: m.k, a: m.a, b: m.b, i: 0, startAt: FBx.now() + CD() } : null;
    } else up.cur = { i: 0, startAt: FBx.now() + CD() };
    try { await FBx.update('duel/party/' + code, up); } catch (e) { fail(e); }
  }

  /* ───────── 🏆 토너먼트 대진: seeds(첫 판 자리) + win{경기 번호: 이긴 사람} 으로 모든 판을 다시 계산 ───────── */
  // 경기 번호 k: 첫 판 0..size/2-1, 다음 판이 이어서. 한쪽이 빈자리('')면 부전승(경기 없이 올라감)
  function bracket(seeds, win) {
    seeds = arr(seeds); win = win || {};
    var rounds = [], slots = seeds.slice(), k = 0;
    while (slots.length > 1) {
      var ms = [], next = [];
      for (var i = 0; i < slots.length; i += 2) {
        var a = slots[i] || '', b = slots[i + 1] || '', w = win[k] || (a && !b ? a : b && !a ? b : '');
        ms.push({ k: k, a: a, b: b, w: w, bye: !!(a && !b) || !!(b && !a) || (!a && !b) });
        next.push(w || (!a && !b ? '' : null)); k++;
      }
      rounds.push(ms); slots = next.map(function (x) { return x == null ? '?' : x; });
    }
    return rounds;
  }
  function nextMatch(seeds, win) {
    var R = bracket(seeds, win);
    for (var r = 0; r < R.length; r++) for (var m = 0; m < R[r].length; m++) {
      var x = R[r][m]; if (x.w || x.bye) continue;
      if (x.a && x.b && x.a !== '?' && x.b !== '?') return x;
    }
    return null;
  }
  function champion() { var R = bracket(room.seeds, room.win); var last = R[R.length - 1]; return last && last[0] && last[0].w || ''; }
  function roundName(r, total) { var left = total - r; return left === 1 ? '결승' : left === 2 ? '준결승' : (r + 1) + '라운드'; }

  /* ───────── 답 · 점수 ───────── */
  function ansOf(uid, i, k) { var A = room.ans || {}; if (room.mode === 'cup') A = A['k' + k] || {}; return A[uid] ? A[uid][i] : null; }
  function sumOf(uid, k) { var A = room.ans || {}; if (room.mode === 'cup') A = A['k' + k] || {}; var a = A[uid] || {}; return Object.keys(a).reduce(function (s, x) { return s + ((a[x] && a[x].pts) || 0); }, 0); }
  function qOf(i, k) { if (room.mode !== 'cup') return room.qs[i]; var L = room.qs.length; return room.qs[(k * (N_CUP + EXTRA) + i) % L]; }
  function racers() { if (room.mode !== 'cup') return active(); return [pOf(room.cur.a), pOf(room.cur.b)].filter(function (p) { return !gone(p.uid); }); }
  function amIn() { return room.mode !== 'cup' || room.cur.a === me.uid || room.cur.b === me.uid; }
  function qKey() { return (room.mode === 'cup' ? room.cur.k + ':' : '') + room.cur.i; }

  function submit(a) {
    if (!room || !room.cur || !amIn()) return;
    var i = room.cur.i, k = room.cur.k, key = qKey();
    if (sentKey === key || ansOf(me.uid, i, k)) return;
    sentKey = key;
    var q = qOf(i, k), now = FBx.now(), st = room.cur.startAt, lim = limitOf(q);
    a = String(a == null ? '' : a).trim().slice(0, 40);
    var ok = !!a && now <= st + lim + 1500 && Bank.isRight(q, a);
    var pts = ok ? 100 + Math.round(50 * Math.max(0, Math.min(1, 1 - (now - st) / lim))) : 0;
    SFX.submit && SFX.submit();
    var p = room.mode === 'cup' ? 'ans/k' + k + '/' + me.uid + '/' + i : 'ans/' + me.uid + '/' + i;
    FBx.set('duel/party/' + code + '/' + p, { a: a, ok: ok, pts: pts }).catch(function () { sentKey = ''; });
  }

  /* ───────── 0.2초마다: 지금 보여 줄 것과 넘길 때 ───────── */
  function step() {
    if (!room || room.st !== 'play' || !room.cur) return;
    var cur = room.cur, i = cur.i, k = cur.k, q = qOf(i, k); if (!q) return;
    var now = FBx.now(), start = cur.startAt, end = start + limitOf(q), rs = racers();
    // 토너먼트: 경기 중인 사람이 나가면 남은 사람이 이김
    if (room.mode === 'cup' && (gone(cur.a) || gone(cur.b))) { if (amLead()) once('ff:' + qKey(), function () { advance('forfeit'); }); return; }
    if (room.mode === 'all' && active().length < 2) { if (amLead()) once('end', function () { advance('end'); }); return; }
    if (now < start) { var n = Math.ceil((start - now) / 1000 * fast()); draw('cd:' + qKey() + ':' + n, function () { drawCount(n); }); return; }
    var mine = amIn() ? ansOf(me.uid, i, k) : null;
    if (amIn() && !mine && now >= end && sentKey !== qKey()) { submit($('paAns') ? $('paAns').value : ''); return; }
    var all = rs.every(function (p) { return ansOf(p.uid, i, k); });
    // 끝까지 답을 못 올리는 사람(연결 문제): 마감 3초 뒤 진행 담당이 '못 냄'으로 채움
    if (!all && now > end + 3000 / fast() && amLead() && ghostKey !== qKey()) {
      ghostKey = qKey(); var up = {};
      rs.forEach(function (p) { if (!ansOf(p.uid, i, k)) up[(room.mode === 'cup' ? 'ans/k' + k + '/' : 'ans/') + p.uid + '/' + i] = { a: '', ok: false, pts: 0, ghost: true }; });
      FBx.update('duel/party/' + code, up).catch(noop);
    }
    if (all) {
      draw('rv:' + qKey(), drawReveal);
      if (advKey !== qKey()) {
        advKey = qKey(); clearTimeout(advT);
        advT = setTimeout(function () { if (room && room.st === 'play' && room.cur && qKey() === advKey) advance('next'); }, RV() + (amLead() ? 0 : 4000 / fast()));
      }
      return;
    }
    draw('q:' + qKey() + ':' + (mine ? 1 : 0) + ':' + rs.map(function (p) { return ansOf(p.uid, i, k) ? 1 : 0; }).join(''), function () { drawQ(mine); });
    var bar = $('paBar'); if (bar) bar.style.width = Math.max(0, Math.min(100, (end - now) / (end - start) * 100)) + '%';
  }
  var onceKey = '';
  function once(k, fn) { if (onceKey === k) return; onceKey = k; fn(); }
  function draw(key, fn) { if (key === lastKey) return; lastKey = key; fn(); }

  // 다음 문제 · 다음 경기 · 끝
  function advance(why) {
    var cur = room.cur, up = {};
    if (room.mode !== 'cup') {
      if (why === 'end' || cur.i + 1 >= room.qs.length) up.st = 'done';
      else up.cur = { i: cur.i + 1, startAt: FBx.now() + CD() };
    } else {
      var w = '';
      if (why === 'forfeit') w = gone(cur.a) ? cur.b : cur.a;
      else if (cur.i + 1 >= N_CUP) {
        var sa = sumOf(cur.a, cur.k), sb = sumOf(cur.b, cur.k);
        if (sa !== sb) w = sa > sb ? cur.a : cur.b;
        else if (cur.i + 1 >= N_CUP + EXTRA) w = (pOf(cur.a).o || 0) <= (pOf(cur.b).o || 0) ? cur.a : cur.b;   // 그래도 같으면 먼저 들어온 사람
      }
      if (!w) up.cur = Object.assign({}, cur, { i: cur.i + 1, startAt: FBx.now() + CD() });
      else {
        var win = Object.assign({}, room.win || {}); win[cur.k] = w;
        // 다음 경기: 나간 사람은 상대가 부전승으로 올라간다
        var nm = nextMatch(room.seeds, win), guard = 0;
        while (nm && guard++ < 16 && (gone(nm.a) || gone(nm.b))) { win[nm.k] = gone(nm.a) ? nm.b : nm.a; nm = nextMatch(room.seeds, win); }
        up.win = win;
        if (nm) up.cur = { k: nm.k, a: nm.a, b: nm.b, i: 0, startAt: FBx.now() + CD() + 1500 / fast() };
        else { up.st = 'done'; up.cur = null; }
      }
    }
    FBx.update('duel/party/' + code, up).catch(noop);
  }

  /* ───────── 화면 ───────── */
  function board() {
    if (room.mode === 'cup') {
      var a = pOf(room.cur.a), b = pOf(room.cur.b), R = bracket(room.seeds, room.win), ri = 0;
      R.forEach(function (ms, r) { ms.forEach(function (m) { if (m.k === room.cur.k) ri = r; }); });
      return '<div class="pa-head"><span>🏆 ' + roundName(ri, R.length) + '</span>' + (amIn() ? '' : '<span class="pa-watch">👀 관전 중</span>') + '</div>' +
        '<div class="du-score"><span class="' + (a.uid === me.uid ? 'me' : '') + '">' + esc(a.n) + ' <b>' + sumOf(a.uid, room.cur.k) + '</b></span><span class="vs">VS</span><span class="' + (b.uid === me.uid ? 'me' : '') + '"><b>' + sumOf(b.uid, room.cur.k) + '</b> ' + esc(b.n) + '</span></div>';
    }
    var rows = active().map(function (p) { return { p: p, s: sumOf(p.uid) }; }).sort(function (x, y) { return y.s - x.s; });
    return '<div class="pa-rank">' + rows.map(function (x, n) { return '<span class="' + (x.p.uid === me.uid ? 'me' : '') + '">' + (n + 1) + '. ' + esc(x.p.n) + ' <b>' + x.s + '</b></span>'; }).join('') + '</div>';
  }
  function total() { return room.mode === 'cup' ? (room.cur.i < N_CUP ? N_CUP : room.cur.i + 1) : room.qs.length; }
  function drawCount(n) {
    var cup = room.mode === 'cup', pre = cup && room.cur.i === 0;
    app(board() + '<div class="pr-card pr-big">' +
      (pre ? '<h2>' + (amIn() ? '⚔️ 내 경기예요!' : '👀 다음 경기') + '</h2><p class="pa-match">' + esc(pOf(room.cur.a).n) + ' <span class="muted">VS</span> ' + esc(pOf(room.cur.b).n) + '</p>' : '') +
      '<p class="muted">' + (room.cur.i + 1) + ' / ' + total() + ' 번째 문제' + (cup && room.cur.i >= N_CUP ? ' · 🔥 동점 한 문제 더!' : '') + '</p><div class="du-count pop">' + Math.max(1, n) + '</div></div>' + (cup ? cupHtml() : ''));
    if (n <= 3) SFX.tick && SFX.tick();
  }
  function drawQ(mine) {
    var i = room.cur.i, k = room.cur.k, q = qOf(i, k), keep = $('paAns') ? $('paAns').value : '', can = amIn(), ch = '';
    if (q.type === 'OX') ch = '<div class="pr-ch ox"><button data-a="O">O</button><button data-a="X">X</button></div>';
    else if (q.type === '객관식') ch = '<div class="pr-ch">' + q.ch.map(function (c, n) { return c ? '<button data-a="' + (n + 1) + '">' + MARKS[n] + ' ' + esc(c) + '</button>' : ''; }).join('') + '</div>';
    else ch = can ? '<div class="pr-ans"><input id="paAns" autocomplete="off" maxlength="40" placeholder="답을 써 주세요"><button class="btn gold" id="paSend">내기</button></div>' : '';
    var who = racers().map(function (p) { return '<span class="' + (ansOf(p.uid, i, k) ? 'done' : '') + '">' + (ansOf(p.uid, i, k) ? '✔ ' : '✍️ ') + esc(p.n) + '</span>'; }).join('');
    app(board() + '<div class="pr-card">' +
      '<div class="pr-top"><span>' + (i + 1) + ' / ' + total() + ' <span class="diff d' + q.diff + '" style="padding:2px 10px;border-radius:99px;color:#111">' + q.diff + '</span></span></div>' +
      '<div class="pr-bar"><i id="paBar" style="width:100%"></i></div>' +
      '<div class="pr-q">' + esc(q.q) + (q.img ? '<img src="' + esc(q.img) + '" alt="" referrerpolicy="no-referrer">' : '') + '</div>' + ch +
      '<div class="pa-who">' + who + '</div>' +
      (!can ? '<p class="du-wait">👀 관전 중이에요. 마음속으로 같이 풀어 봐요!</p>' : mine ? '<p class="du-wait">✔ 냈어요! 친구들을 기다려요…</p>' : '') + '</div>' +
      (room.mode === 'cup' ? cupHtml() : '') +
      '<div class="pr-row"><button class="btn ghost" id="paLeave">' + (can ? '그만하기 (지는 것으로 돼요)' : '방에서 나가기') + '</button></div>');
    $('paLeave').onclick = async function () { if (!can || await AK.confirm('지금 나가면 진 것으로 기록돼요. 나갈까요?')) leave(); };
    var btns = $('app').querySelectorAll('[data-a]');
    if (!can) { btns.forEach(function (b) { b.disabled = true; }); return; }
    if (mine) { $('app').querySelectorAll('[data-a],#paAns,#paSend').forEach(function (b) { b.disabled = true; if (b.dataset && b.dataset.a === mine.a) b.classList.add('sel'); }); if ($('paAns')) $('paAns').value = mine.a; return; }
    btns.forEach(function (b) { b.onclick = function () { submit(b.dataset.a); }; });
    if ($('paSend')) {
      if (keep) $('paAns').value = keep;
      $('paSend').onclick = function () { if ($('paAns').value.trim()) submit($('paAns').value); else $('paAns').focus(); };
      $('paAns').onkeydown = function (e) { if (e.key === 'Enter' && $('paAns').value.trim()) submit($('paAns').value); };
      setTimeout(function () { $('paAns') && !$('paAns').disabled && $('paAns').focus(); }, 50);
    }
  }
  function drawReveal() {
    var i = room.cur.i, k = room.cur.k, q = qOf(i, k), rs = racers();
    var one = function (p) {
      var a = ansOf(p.uid, i, k) || {}, shown = q.type === '객관식' && a.a ? MARKS[+a.a - 1] : String(a.a || '').slice(0, 8);
      return '<div class="du-side ' + (a.ok ? 'ok' : 'no') + (p.uid === me.uid ? ' me' : '') + '">' + AV.svg({ g: p.g === 'f' ? 'f' : 'm', pose: a.ok ? 'cheer' : 'show', face: a.ok ? 'happy' : 'sad', board: AV.answerBoard(q.type, shown, a.ok ? 'ok' : 'no') }) +
        '<div class="nm">' + esc(p.n) + (p.uid === me.uid ? ' (나)' : '') + '</div><div class="pt">' + (a.ok ? '+' + a.pts : a.a ? '❌' : '⏰') + '</div></div>';
    };
    app(board() + '<div class="pr-card"><div class="du-vs pa-vs n' + Math.min(rs.length, 8) + '">' + rs.map(one).join('') + '</div>' +
      '<div class="du-answer">정답 <b>' + esc(Bank.answerText(q)) + '</b>' + (q.exp ? '<br><span class="muted">' + esc(q.exp) + '</span>' : '') + '</div></div>' + (room.mode === 'cup' ? cupHtml() : ''));
    var m = amIn() ? ansOf(me.uid, i, k) : null;
    if (m) { if (m.ok) SFX.go && SFX.go(); else SFX.beep && SFX.beep(); }
  }
  // 대진표: 라운드마다 줄, 지금 경기는 반짝, 이긴 사람은 굵게
  function cupHtml() {
    var R = bracket(room.seeds, room.win), cur = room.cur || {};
    var nm = function (u) { return u === '' ? '<i class="muted">부전승</i>' : u === '?' ? '<i class="muted">?</i>' : esc(pOf(u).n) + (gone(u) ? ' 🚪' : ''); };
    return '<div class="pr-card pa-cup"><h3>🏆 대진표</h3><div class="pa-rounds">' + R.map(function (ms, r) {
      return '<div class="pa-round"><b>' + roundName(r, R.length) + '</b>' + ms.map(function (m) {
        if (!m.a && !m.b) return '';
        var now = room.st === 'play' && cur.k === m.k;
        return '<div class="pa-m' + (now ? ' now' : '') + '"><span class="' + (m.w && m.w === m.a ? 'w' : '') + '">' + nm(m.a) + '</span><span class="' + (m.w && m.w === m.b ? 'w' : '') + '">' + nm(m.b) + '</span></div>';
      }).join('') + '</div>';
    }).join('') + '</div></div>';
  }

  /* ───────── 끝: 순위 · 전적 ───────── */
  function result() {
    // [{p, s, rank}] — 개인전은 점수순(같은 점수 같은 등수), 토너먼트는 우승 1 · 결승 진 사람 2 · 나머지는 떨어진 판 순서
    if (room.mode !== 'cup') {
      var rows = players().map(function (p) { return { p: p, s: sumOf(p.uid) }; }).sort(function (a, b) { return b.s - a.s; });
      rows.forEach(function (x, n) { x.rank = n && rows[n - 1].s === x.s ? rows[n - 1].rank : n + 1; });
      return rows;
    }
    var R = bracket(room.seeds, room.win), out = {}, ch = champion();
    R.forEach(function (ms, r) { ms.forEach(function (m) { [m.a, m.b].forEach(function (u) { if (u && u !== '?' && m.w && u !== m.w) out[u] = R.length - r + 1; }); }); });
    return players().map(function (p) { return { p: p, s: 0, rank: p.uid === ch ? 1 : out[p.uid] || R.length + 1 }; }).sort(function (a, b) { return a.rank - b.rank; });
  }
  function drawDone() {
    if (lastKey === 'done') return; lastKey = 'done'; finished = true;
    clearInterval(tick); tick = 0; clearTimeout(advT);
    var rows = result(), mine = rows.filter(function (x) { return x.p.uid === me.uid; })[0] || { rank: rows.length };
    var firsts = rows.filter(function (x) { return x.rank === 1; }).length, quit = gone(me.uid);
    var res = quit ? 'l' : mine.rank === 1 ? (firsts > 1 ? 'd' : 'w') : 'l';
    var rec = C.rec || { w: 0, l: 0, d: 0, p: 0 }, before = rec.p || 0, gain = res === 'w' ? 3 : res === 'd' ? 2 : 1;
    var cup = room.mode === 'cup';
    var paint = function () {
      var R = C.rec || rec;
      app('<div class="pr-card pr-big du-end ' + res + '"><h2>' + (cup ? (res === 'w' ? '🏆 우승했어요!' : '토너먼트가 끝났어요') : res === 'w' ? '🥇 1등이에요!' : res === 'd' ? '🤝 공동 1등이에요!' : mine.rank + '등이에요') + '</h2>' +
        '<ol class="pa-final">' + rows.map(function (x) {
          var medal = x.rank === 1 ? '🥇' : x.rank === 2 ? '🥈' : x.rank === 3 ? '🥉' : x.rank + '등';
          return '<li class="' + (x.p.uid === me.uid ? 'me' : '') + '"><span class="md">' + medal + '</span>' + AV.svg({ g: x.p.g === 'f' ? 'f' : 'm', pose: x.rank === 1 ? 'cheer' : 'show', face: x.rank === 1 ? 'happy' : 'smile', board: { kind: 'text', text: cup ? (x.rank === 1 ? '우승' : '') : x.s + '점' } }) +
            '<span class="nm">' + esc(x.p.n) + (gone(x.p.uid) ? ' <span class="muted">(나감)</span>' : '') + '</span>' + (cup ? '' : '<b>' + x.s + '점</b>') + '</li>';
        }).join('') + '</ol>' + (cup ? cupHtml() : '') +
        '<p class="du-rec">' + C.gradeHtml(R.p) + ' <b>' + C.recText(R) + '</b> · 대결 점수 ' + (R.p || 0) + '점 <span class="du-gain">+' + gain + '</span></p></div>' +
        '<div class="pr-row"><button class="btn gold" id="paAgain">👥 대결 홈으로</button></div>');
      $('paAgain').onclick = function () { var c = code; stop(); if (FBx && FBx.onDisc) try { FBx.onDisc('duel/party/' + c + '/left/' + me.uid).cancel(); } catch (e) { } C.home(); };
      if (res === 'w') { FX.confetti && FX.confetti(180); SFX.fanfare && SFX.fanfare(); }
    };
    if (room.recd && room.recd[me.uid]) { paint(); return; }
    var nr = { n: me.n, g: me.g, w: (rec.w || 0) + (res === 'w' ? 1 : 0), l: (rec.l || 0) + (res === 'l' ? 1 : 0), d: (rec.d || 0) + (res === 'd' ? 1 : 0), p: before + gain, at: FBx.ts() };
    if (rec.hs) nr.hs = rec.hs;
    FBx.set('duel/party/' + code + '/recd/' + me.uid, true).then(function () { return FBx.set('duel/rec/' + me.uid, nr); }).then(function () { C.setRec(nr); }).catch(noop).then(paint);
  }

  return { make: make, join: join, leave: leave, MODE: MODE, MIN: MIN, MAX: MAX, _bracket: bracket, _next: nextMatch, _state: function () { return { code: code, room: room }; } };
})();
