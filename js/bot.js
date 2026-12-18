/**
 * 도전! 골든벨 — 🤖 컴퓨터(봇)와 연습 대결 (대결 홈에서, 2026-12-18)
 *
 * 친구가 없을 때 혼자 하는 1대1 대결. 인공지능(API)을 부르지 않는다 — 문제 정답이 이미 기기에 있으니
 * 봇은 '몇 % 확률로 맞히고 몇 초 뒤에 내는지'만 정해져 있다. 인터넷이 없어도 되고 비용도 0.
 *  - 난이도 3단계 LEVELS: 🐣 새싹봇(50%·느림) · 🤖 보통봇(70%) · 👑 골든벨봇(90%·빠름)
 *    문제 난이도에 따라 정답률이 바뀜(하 +15%p · 상 −15%p) → 쉬운 건 잘 맞히고 어려운 건 자주 틀려서 사람 같음
 *  - 문제·점수는 1대1과 같음: 내 📚 범위에서 7문제, 맞히면 100 + 빨리 낼수록 최대 50
 *  - 전적: **1대1 전적·대결 점수·순위(duel/rec)에는 넣지 않는다**(봇만 이겨 등급을 올리지 않게).
 *    이 기기에만 '봇 기록' gb_bot = {lv: {w, l, d}} 로 따로 보여 준다.
 * Firebase 를 쓰지 않는다(접속 표시만 '대결 중'으로 바꿔 둠 — 친구 신청이 오면 '대결 중'으로 거절됨).
 */
'use strict';
var Bot = (function () {
  var N_Q = 7;
  var LEVELS = {
    easy: { n: '새싹봇', ic: '🐣', acc: 0.5, t: [0.55, 0.95], g: 'f', tip: '정답률 50% · 느긋해요' },
    mid:  { n: '보통봇', ic: '🤖', acc: 0.7, t: [0.35, 0.8], g: 'm', tip: '정답률 70%' },
    hard: { n: '골든벨봇', ic: '👑', acc: 0.9, t: [0.15, 0.5], g: 'm', tip: '정답률 90% · 빨라요' }
  };
  var DIFF = { 하: 0.15, 중: 0, 상: -0.15 };
  var fast = function () { return window.__duelFast || 1; };
  var CD = function () { return 3500 / fast(); }, RV = function () { return 3400 / fast(); };
  var limitOf = function (q) { return (q.type === '단답' ? 25000 : 15000) / fast(); };
  var now = function () { return Date.now(); };

  var C = null, G = null;   // G = 지금 판 {lv, L, qs, i, start, mine[], bot[], phase, t}

  function app(h) { $('app').innerHTML = '<div class="pr-play">' + h + '</div>'; }
  function recs() { var r = store('gb_bot'); return r && typeof r === 'object' ? r : {}; }
  function recOf(lv) { var r = recs()[lv] || {}; return { w: r.w || 0, l: r.l || 0, d: r.d || 0 }; }
  // 대결 홈 카드에 넣을 단추들 (duel.js drawHome 이 부름)
  function homeHtml() {
    return '<div class="bo-make"><b>🤖 컴퓨터와 연습 대결</b><span class="muted">친구가 없을 때! 1대1 전적에는 안 들어가요</span>' +
      Object.keys(LEVELS).map(function (k) {
        var L = LEVELS[k], r = recOf(k);
        return '<button class="btn" data-bot="' + k + '">' + L.ic + ' ' + L.n + '<small>' + L.tip + '</small>' +
          '<small class="bo-rec">' + (r.w + r.l + r.d ? '이김 ' + r.w + ' · 짐 ' + r.l + (r.d ? ' · 비김 ' + r.d : '') : '아직 안 해 봤어요') + '</small></button>';
      }).join('') + '</div>';
  }

  function start(lv) {
    C = Duel.ctx();
    var L = LEVELS[lv] || LEVELS.mid, qs = C.pickQs(N_Q).map(C.normQ);
    if (qs.length < 3) return toast('문제 범위를 더 골라 주세요 (문제가 3개는 있어야 해요)');
    SFX.unlock && SFX.unlock();
    C.setView('room'); C.presence('duel');
    G = { lv: lv, L: L, qs: qs, i: 0, start: now() + CD(), mine: [], bot: [], key: '', t: 0, adv: 0 };
    plan(0);
    G.t = setInterval(step, 100);
  }
  // 이 문제에서 봇이 낼 답과 시각을 미리 정한다
  function plan(i) {
    var q = G.qs[i], lim = limitOf(q), p = Math.max(0.05, Math.min(0.98, G.L.acc + (DIFF[q.diff] || 0)));
    var ok = Math.random() < p, f = G.L.t[0] + Math.random() * (G.L.t[1] - G.L.t[0]);
    if (!ok && Math.random() < 0.25) f = 1.2;   // 가끔은 시간 안에 못 냄(⏰)
    var a = ok ? rightOf(q) : wrongOf(q), at = f * lim;
    G.botPlan = { a: f > 1 ? '' : a, at: at, ok: ok && f <= 1, pts: ok && f <= 1 ? 100 + Math.round(50 * (1 - f)) : 0 };
  }
  function rightOf(q) { return q.type === '객관식' ? String(q.a).replace(/[^1-4]/g, '').slice(0, 1) || '1' : q.type === 'OX' ? String(q.a).toUpperCase().slice(0, 1) : String(q.a); }
  function wrongOf(q) {
    if (q.type === 'OX') return rightOf(q) === 'O' ? 'X' : 'O';
    if (q.type === '객관식') { var r = +rightOf(q), c = [1, 2, 3, 4].filter(function (n) { return n !== r && q.ch[n - 1]; }); return String(c[Math.floor(Math.random() * c.length)] || ((r % 4) + 1)); }
    return '모르겠어요';
  }
  function stop() { if (G) { clearInterval(G.t); clearTimeout(G.adv); } G = null; }
  function quit() { stop(); C.home(); }

  function step() {
    if (!G || G.done) return;
    var i = G.i, q = G.qs[i], t = now(), st = G.start, end = st + limitOf(q);
    if (t < st) { var n = Math.ceil((st - t) / 1000 * fast()); draw('cd:' + i + ':' + n, function () { drawCount(n); }); return; }
    if (!G.bot[i] && t - st >= G.botPlan.at) G.bot[i] = { a: G.botPlan.a, ok: G.botPlan.ok, pts: G.botPlan.pts };
    if (!G.mine[i] && t >= end) submit($('boAns') ? $('boAns').value : '');
    if (!G.bot[i] && t >= end) G.bot[i] = { a: '', ok: false, pts: 0 };
    if (G.mine[i] && G.bot[i]) {
      draw('rv:' + i, drawReveal);
      if (!G.adv) G.adv = setTimeout(next, RV());
      return;
    }
    draw('q:' + i + ':' + (G.mine[i] ? 1 : 0) + (G.bot[i] ? 1 : 0), drawQ);
    var bar = $('boBar'); if (bar) bar.style.width = Math.max(0, Math.min(100, (end - t) / (end - st) * 100)) + '%';
  }
  function next() {
    G.adv = 0;
    if (G.i + 1 >= G.qs.length) return done();
    G.i++; G.start = now() + CD(); plan(G.i);
  }
  function draw(k, fn) { if (k === G.key) return; G.key = k; fn(); }
  function sum(A) { return A.reduce(function (s, a) { return s + ((a && a.pts) || 0); }, 0); }
  function submit(a) {
    var i = G.i; if (G.mine[i]) return;
    var q = G.qs[i], t = now(), lim = limitOf(q);
    a = String(a == null ? '' : a).trim().slice(0, 40);
    var ok = !!a && t <= G.start + lim + 1500 && Bank.isRight(q, a);
    G.mine[i] = { a: a, ok: ok, pts: ok ? 100 + Math.round(50 * Math.max(0, Math.min(1, 1 - (t - G.start) / lim))) : 0 };
    SFX.submit && SFX.submit();
    step();
  }

  /* ───────── 화면 (1대1 대결과 같은 모양) ───────── */
  function score() {
    return '<div class="du-score"><span class="me">' + esc(C.me.n) + ' <b>' + sum(G.mine) + '</b></span><span class="vs">VS</span><span><b>' + sum(G.bot) + '</b> ' + G.L.ic + ' ' + G.L.n + '</span></div>';
  }
  function drawCount(n) {
    app(score() + '<div class="pr-card pr-big">' + (G.i === 0 ? '<h2>' + G.L.ic + ' ' + G.L.n + '과 대결!</h2><p class="muted">' + G.L.tip + '</p>' : '') +
      '<p class="muted">' + (G.i + 1) + ' / ' + G.qs.length + ' 번째 문제</p><div class="du-count pop">' + Math.max(1, n) + '</div></div>');
    if (n <= 3) SFX.tick && SFX.tick();
  }
  function drawQ() {
    var i = G.i, q = G.qs[i], mine = G.mine[i], his = G.bot[i], keep = $('boAns') ? $('boAns').value : '', ch = '';
    if (q.type === 'OX') ch = '<div class="pr-ch ox"><button data-a="O">O</button><button data-a="X">X</button></div>';
    else if (q.type === '객관식') ch = '<div class="pr-ch">' + q.ch.map(function (c, k) { return c ? '<button data-a="' + (k + 1) + '">' + MARKS[k] + ' ' + esc(c) + '</button>' : ''; }).join('') + '</div>';
    else ch = '<div class="pr-ans"><input id="boAns" autocomplete="off" maxlength="40" placeholder="답을 써 주세요"><button class="btn gold" id="boSend">내기</button></div>';
    app(score() + '<div class="pr-card">' +
      '<div class="pr-top"><span>' + (i + 1) + ' / ' + G.qs.length + ' <span class="diff d' + q.diff + '" style="padding:2px 10px;border-radius:99px;color:#111">' + q.diff + '</span></span>' +
      '<span class="du-opp">' + (his ? '✔ ' + G.L.n + ' 냈어요' : G.L.ic + ' ' + G.L.n + ' 생각 중…') + '</span></div>' +
      '<div class="pr-bar"><i id="boBar" style="width:100%"></i></div>' +
      '<div class="pr-q">' + esc(q.q) + (q.img ? '<img src="' + esc(q.img) + '" alt="" referrerpolicy="no-referrer">' : '') + '</div>' + ch +
      (mine ? '<p class="du-wait">✔ 냈어요! ' + G.L.n + '을 기다려요…</p>' : '') + '</div>' +
      '<div class="pr-row"><button class="btn ghost" id="boQuit">그만하기</button></div>');
    $('boQuit').onclick = async function () { if (await AK.confirm('봇 대결을 그만할까요? (진 것으로 기록돼요)')) { save('l'); quit(); } };
    if (mine) { $('app').querySelectorAll('[data-a],#boAns,#boSend').forEach(function (b) { b.disabled = true; if (b.dataset && b.dataset.a === mine.a) b.classList.add('sel'); }); if ($('boAns')) $('boAns').value = mine.a; return; }
    $('app').querySelectorAll('[data-a]').forEach(function (b) { b.onclick = function () { submit(b.dataset.a); }; });
    if ($('boSend')) {
      if (keep) $('boAns').value = keep;
      $('boSend').onclick = function () { if ($('boAns').value.trim()) submit($('boAns').value); else $('boAns').focus(); };
      $('boAns').onkeydown = function (e) { if (e.key === 'Enter' && $('boAns').value.trim()) submit($('boAns').value); };
      setTimeout(function () { $('boAns') && !$('boAns').disabled && $('boAns').focus(); }, 50);
    }
  }
  function side(p, a, tag) {
    var q = G.qs[G.i], shown = q.type === '객관식' && a.a ? MARKS[+a.a - 1] : String(a.a || '').slice(0, 8);
    return '<div class="du-side ' + (a.ok ? 'ok' : 'no') + '">' + AV.svg({ g: p.g === 'f' ? 'f' : 'm', pose: a.ok ? 'cheer' : 'show', face: a.ok ? 'happy' : 'sad', board: AV.answerBoard(q.type, shown, a.ok ? 'ok' : 'no') }) +
      '<div class="nm">' + esc(p.n) + tag + '</div><div class="pt">' + (a.ok ? '+' + a.pts : a.a ? '❌' : '⏰') + '</div></div>';
  }
  function drawReveal() {
    var q = G.qs[G.i], m = G.mine[G.i];
    app(score() + '<div class="pr-card"><div class="du-vs">' + side(C.me, m, ' (나)') + side({ n: G.L.ic + ' ' + G.L.n, g: G.L.g }, G.bot[G.i], '') + '</div>' +
      '<div class="du-answer">정답 <b>' + esc(Bank.answerText(q)) + '</b>' + (q.exp ? '<br><span class="muted">' + esc(q.exp) + '</span>' : '') + '</div></div>');
    if (m.ok) SFX.go && SFX.go(); else SFX.beep && SFX.beep();
  }
  function save(res) {
    if (!G || G.saved) return; G.saved = true;
    var all = recs(), r = recOf(G.lv); r[res]++; all[G.lv] = r; store('gb_bot', all);
  }
  function done() {
    G.done = true; clearInterval(G.t);
    var a = sum(G.mine), b = sum(G.bot), res = a > b ? 'w' : a < b ? 'l' : 'd';
    save(res);
    var r = recOf(G.lv), lv = G.lv, L = G.L;
    var marks = function (A) { return G.qs.map(function (_, k) { var x = A[k]; return '<i class="' + (x ? (x.ok ? 'ok' : 'no') : '') + '"></i>'; }).join(''); };
    app('<div class="pr-card pr-big du-end ' + res + '"><h2>' + (res === 'w' ? '🏆 ' + L.n + '을 이겼어요!' : res === 'd' ? '🤝 비겼어요!' : '아쉽게 졌어요') + '</h2>' +
      '<div class="du-vs">' +
        '<div class="du-side ' + (res === 'w' ? 'ok' : '') + '">' + AV.svg({ g: C.me.g, pose: res === 'w' ? 'cheer' : 'show', face: res === 'l' ? 'sad' : 'happy', board: { kind: 'text', text: a + '점' } }) + '<div class="nm">' + esc(C.me.n) + ' (나)</div><div class="du-marks">' + marks(G.mine) + '</div></div>' +
        '<div class="du-side ' + (res === 'l' ? 'ok' : '') + '">' + AV.svg({ g: L.g, pose: res === 'l' ? 'cheer' : 'show', face: res === 'w' ? 'sad' : 'happy', board: { kind: 'text', text: b + '점' } }) + '<div class="nm">' + L.ic + ' ' + L.n + '</div><div class="du-marks">' + marks(G.bot) + '</div></div>' +
      '</div>' +
      '<p class="du-rec">' + L.ic + ' ' + L.n + ' 기록: 이김 <b>' + r.w + '</b> · 짐 ' + r.l + (r.d ? ' · 비김 ' + r.d : '') + '</p>' +
      '<p class="muted">봇 대결은 1대1 전적·대결 점수에는 들어가지 않아요.' + (res === 'w' && lv !== 'hard' ? ' 다음 봇에도 도전해 봐요!' : '') + '</p></div>' +
      '<div class="pr-row"><button class="btn gold" id="boAgain">🔁 한 판 더</button>' + (res === 'w' && lv !== 'hard' ? '<button class="btn" id="boUp">' + (lv === 'easy' ? '🤖 보통봇' : '👑 골든벨봇') + ' 도전</button>' : '') +
      '<button class="btn ghost" id="boHome">← 대결 홈으로</button></div>');
    $('boAgain').onclick = function () { stop(); start(lv); };
    if ($('boUp')) $('boUp').onclick = function () { stop(); start(lv === 'easy' ? 'mid' : 'hard'); };
    $('boHome').onclick = quit;
    if (res === 'w') { FX.confetti && FX.confetti(140); SFX.fanfare && SFX.fanfare(); }
  }

  return { start: start, homeHtml: homeHtml, stop: stop, LEVELS: LEVELS, _plan: function () { return G && G.botPlan; }, _state: function () { return G; } };
})();
