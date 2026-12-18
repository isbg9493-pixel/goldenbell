/**
 * 도전! 골든벨 — 혼자 연습 (practice.html)
 *
 * 방·Firebase 없이 기본 문제은행(data/questions.js)으로 혼자 푸는 모드. 체크보드 학생 화면의 '바로가기'에서 들어온다.
 *  - 범위: 과목·분류 → 소단원 고르기(과목마다 접어 둠, 누르면 펼침). 선생님이 숨긴 과목·소단원(practice/hide)은 아예 안 보인다
 *  - 모드: 🔔 골든벨(한 번 틀리면 끝, 몇 문제까지 버텼나) / 📚 연습(끝까지, 틀린 문제 다시 풀기)
 *  - 문제 수 10·20·30, 문제마다 시간 제한(선택 20초)
 *  - 기록(최고 기록)은 이 기기에만(localStorage 'gb_pr_best'). MKL·서버 저장 없음(연습이라 보상도 없다)
 * 선생님이 올린 다른 과목 문제는 진행 화면이 practice/{custom, alts} 에 사본을 둬서 함께 나온다(Firebase 연결이 안 되면 기본 문제만).
 */
'use strict';
(function () {
  Bank.load(null, null);
  var HIDE = {};   // 🙈 선생님이 숨긴 범위(practice/hide = '과목·분류' 또는 '과목·분류|소단원' 을 줄마다) — 혼자 연습·대결 모두에서 빠진다
  var gkOf = function (q) { return q.subj + (q.cat ? ' · ' + q.cat : ''); };
  var shown = function (q) { return q.use && !HIDE[gkOf(q)] && !HIDE[gkOf(q) + '|' + q.sub]; };
  var ALL = Bank.all().filter(shown);
  var EXTRA = 0;   // 선생님이 연 문제 수
  // Firebase 가 붙으면 선생님이 열어 둔 문제(practice/custom)를 합치고 숨긴 범위(practice/hide)를 뺀다. 판을 하는 중이면 처음 화면으로 돌아갈 때 반영
  fbReady.then(function (FB) { return FB.get('practice'); }).then(function (p) {
    if (!p) return;
    HIDE = {};
    String(p.hide || '').split('\n').forEach(function (k) { if (k) HIDE[k] = true; });
    if (p.custom) {
      Bank.load(p.custom, p.alts);
      EXTRA = Object.keys(p.custom).filter(function (k) { return p.custom[k] && p.custom[k].use !== false && !p.custom[k].del; }).length;
    }
    ALL = Bank.all().filter(shown);
    if ((!P || P.over) && !(window.Duel && Duel.busy())) home();   // 대결 화면에 있으면 건드리지 않는다
  }).catch(function (e) { console.warn('[practice] 선생님 문제 없이 기본 문제로', e); });
  var DPT = { 하: 1, 중: 2, 상: 3 };
  var SET = store('gb_pr_set') || { mode: 'bell', n: 10, timer: true, subs: null, g: 'm' };
  var P = null;   // 지금 판
  /* 📝 오답 공책 (2026-12-11): 틀린 문제 ID 를 이 기기에 모아 두었다가 '틀렸던 문제만 다시 풀기' — 예전엔 그 판이 끝나면 사라졌다.
     다시 풀어서 맞히면 공책에서 빠진다. 최대 100개(오래된 것부터 빠짐) */
  var NOTE = store('gb_pr_note') || [];
  function noteList() { return NOTE.map(function (id) { return Bank.get(id); }).filter(function (q) { return q && q.use; }); }
  function noteAdd(id) { NOTE = NOTE.filter(function (x) { return x !== id; }); NOTE.push(id); if (NOTE.length > 100) NOTE = NOTE.slice(-100); store('gb_pr_note', NOTE); }
  function noteDel(id) { NOTE = NOTE.filter(function (x) { return x !== id; }); store('gb_pr_note', NOTE); }

  /* 📂 범위 고르기 (2026-12-18): 과목마다 접어 두고(details), 과목을 누르면 소단원이 펼쳐진다.
     접힌 줄에도 '골랐어요 n / m 단원'·[모두 고르기/해제]가 보인다. 펼친 과목은 이 화면에서만 기억(OPEN).
     혼자 연습 ④ 범위와 ⚔️ 대결 범위 고르기 화면(duel.js)이 같이 쓴다 → PR.rangeHtml / PR.rangeBind */
  var OPEN = {};
  function rangeHtml() {
    if (!SET.subs) SET.subs = {};
    var G = groups();
    if (!G.length) return '<p class="muted">고를 수 있는 문제가 없어요.</p>';
    return G.map(function (g) {
      var on = g.subs.filter(function (x) { return SET.subs[x.key] !== false; }).length, all = on === g.subs.length;
      return '<details class="pr-grp' + (on ? ' some' : '') + '" data-g="' + esc(g.name) + '"' + (OPEN[g.name] ? ' open' : '') + '>' +
        '<summary><span class="pr-gname">' + esc(g.name) + '</span><span class="pr-gcount">' + (on ? '✅ ' + on + ' / ' + g.subs.length + ' 단원' : '고르지 않음') + '</span>' +
        '<button class="btn ghost pr-gall" data-all="' + esc(g.name) + '">' + (all ? '모두 해제' : '모두 고르기') + '</button></summary>' +
        '<div class="pr-sub">' + g.subs.map(function (x) { return '<label><input type="checkbox" data-s="' + esc(x.key) + '"' + (SET.subs[x.key] !== false ? ' checked' : '') + '> ' + esc(subLabel(x)) + '<small>' + x.n + '문제</small></label>'; }).join('') + '</div></details>';
    }).join('');
  }
  // after: 고른 것이 바뀐 뒤 다시 그리기(접힌 줄의 숫자를 고치려고)
  function rangeBind(root, after) {
    var G = groups();
    root.querySelectorAll('details.pr-grp').forEach(function (d) { d.addEventListener('toggle', function () { OPEN[d.dataset.g] = d.open; }); });
    root.querySelectorAll('[data-s]').forEach(function (c) { c.onchange = function () { SET.subs[c.dataset.s] = c.checked; save(); after(); }; });
    root.querySelectorAll('[data-all]').forEach(function (bt) {
      bt.onclick = function (e) {
        e.preventDefault(); e.stopPropagation();   // 접힌 줄 안의 단추라서, 누를 때 과목이 펼쳐지거나 접히지 않게
        var g = G.filter(function (x) { return x.name === bt.dataset.all; })[0]; if (!g) return;
        var on = !g.subs.every(function (x) { return SET.subs[x.key] !== false; });
        g.subs.forEach(function (x) { SET.subs[x.key] = on; }); save(); SFX.tick(); after();
      };
    });
  }

  // 과목·분류 → 소단원 묶음
  function groups() {
    var by = {};
    ALL.forEach(function (q) {
      var gk = q.subj + (q.cat ? ' · ' + q.cat : '');
      var g = by[gk] || (by[gk] = { name: gk, subs: {} });
      var sk = gk + '|' + q.sub;
      (g.subs[sk] = g.subs[sk] || { key: sk, sub: q.sub, n: 0 }).n++;
    });
    return Object.keys(by).map(function (k) {
      var g = by[k];
      return { name: g.name, subs: Object.keys(g.subs).sort(function (a, b) { return a.localeCompare(b, 'ko', { numeric: true }); }).map(function (s) { return g.subs[s]; }) };
    });
  }
  var subKey = function (q) { return gkOf(q) + '|' + q.sub; };
  var subLabel = function (s) { return s.sub + (SUBNAME && SUBNAME[s.sub] ? ' ' + SUBNAME[s.sub] : ''); };
  var best = function () { return store('gb_pr_best') || { bell: 0, prac: 0 }; };

  /* ---------- 시작 화면 ---------- */
  function home() {
    stopTimer();
    if (!SET.subs) SET.subs = {};   // 정하지 않은 소단원(새 과목 포함)은 고른 것으로 본다
    var b = best();
    var opt = function (k, v, label) { return '<button data-k="' + k + '" data-v="' + v + '" class="' + (String(SET[k]) === String(v) ? 'on' : '') + '">' + label + '</button>'; };
    // 🖥️ 넓은 화면(아이패드·PC)에서는 두 칸: 왼쪽 = 대결·오답 공책·①②③·시작 / 오른쪽 = ④ 범위 (css .pr-home 의 grid-template-areas)
    $('app').innerHTML = '<div class="pr-home"><div class="pr-a-head">' +
      '<div style="text-align:center">' + bellSVG(110) + '</div><h1 class="pr-title">골든벨 혼자 연습</h1>' +
      (EXTRA ? '<p class="pr-best">📚 선생님이 연 문제 ' + EXTRA + '개도 함께 나와요</p>' : '') +
      '<p class="pr-best">🏆 내 최고 기록 — 골든벨 <b>' + b.bell + '</b>문제 연속 · 연습 <b>' + b.prac + '</b>점</p></div>' +
      '<div class="pr-card du-entry pr-a-duel"><h3>⚔️ 친구와 1대1 대결</h3><p class="muted" style="margin:0 0 10px">같은 문제 7개를 동시에 풀어 겨뤄요. 전적과 등급이 쌓여요!</p><p class="du-online" id="duOnline">' + esc(window.Duel ? Duel.online() : '') + '</p><button class="btn gold pr-go" id="duel">⚔️ 1대1 대결 하러 가기</button></div>' +
      (noteList().length ? '<div class="pr-card pr-a-note"><h3>📝 오답 공책 <span class="muted" style="font-size:15px">' + noteList().length + '문제</span></h3><p class="muted" style="margin:0 0 10px">전에 틀렸던 문제만 모아서 다시 풀어요. 맞히면 공책에서 지워져요.</p><button class="btn pr-go" id="note">📝 틀렸던 문제 다시 풀기</button></div>' : '') +
      '<div class="pr-a-opts"><div class="pr-card"><h3>① 어떻게 할까요?</h3><div class="pr-opts">' +
        opt('mode', 'bell', '🔔 골든벨 (틀리면 끝)') + opt('mode', 'prac', '📚 연습 (끝까지)') + '</div></div>' +
      '<div class="pr-card"><h3>② 몇 문제?</h3><div class="pr-opts">' + opt('n', 10, '10문제') + opt('n', 20, '20문제') + opt('n', 30, '30문제') +
        opt('timer', true, '⏱ 시간 제한 (20초·단답 30초)') + opt('timer', false, '⏱ 시간 제한 없음') + '</div></div>' +
      '<div class="pr-card"><h3>③ 내 캐릭터</h3><div class="pr-opts">' + opt('g', 'm', '🧒 남학생') + opt('g', 'f', '👧 여학생') + '</div></div></div>' +
      '<div class="pr-card pr-a-range"><h3>④ 범위 <span class="muted" style="font-size:15px">과목을 누르면 단원이 펼쳐져요</span></h3>' + rangeHtml() +
      '</div><div class="pr-a-go"><button class="btn gold pr-go" id="go">시작! 🔔</button></div></div>';
    $('app').querySelectorAll('.pr-opts button').forEach(function (bt) {
      bt.onclick = function () { var v = bt.dataset.v; SET[bt.dataset.k] = v === 'true' ? true : v === 'false' ? false : isNaN(+v) ? v : +v; SFX.tick(); save(); home(); };
    });
    rangeBind($('app'), home);
    $('go').onclick = start;
    $('duel').onclick = function () { SFX.unlock(); Duel.home({ range: true }); };   // 대결 들어가면 문제 범위부터 고른다
    if ($('note')) $('note').onclick = function () { start(shuffle(noteList()).slice(0, 20), true); };
  }
  function save() { store('gb_pr_set', SET); }

  /* ---------- 한 판 ---------- */
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function start(list, fromNote) {
    SFX.unlock();
    var pool = Array.isArray(list) ? list.slice() : ALL.filter(function (q) { return SET.subs[subKey(q)] !== false; });
    if (!pool.length) return toast('범위를 하나 이상 골라 주세요');
    pool = shuffle(pool).slice(0, Array.isArray(list) ? pool.length : SET.n);
    // 골든벨은 진짜 대회처럼 쉬운 문제부터
    if (SET.mode === 'bell' && !Array.isArray(list)) pool.sort(function (a, b) { return DPT[a.diff] - DPT[b.diff]; });
    P = { qs: pool, i: 0, ok: 0, score: 0, miss: [], retry: Array.isArray(list), note: !!fromNote };
    ask();
  }
  function ask() {
    stopTimer();
    var q = P.qs[P.i];
    var lives = SET.mode === 'bell' && !P.retry ? '🔔' : '';
    var ch = '';
    if (q.type === 'OX') ch = '<div class="pr-ch ox"><button data-a="O">O</button><button data-a="X">X</button></div>';
    else if (q.type === '객관식') ch = '<div class="pr-ch">' + q.ch.map(function (c, i) { return c ? '<button data-a="' + (i + 1) + '">' + MARKS[i] + ' ' + esc(c) + '</button>' : ''; }).join('') + '</div>';
    else ch = '<div class="pr-ans"><input id="ans" autocomplete="off" placeholder="답을 써 주세요"><button class="btn gold" id="send">내기</button></div>';
    $('app').innerHTML = '<div class="pr-play"><div class="pr-card">' +
      '<div class="pr-top"><span>' + (P.i + 1) + ' / ' + P.qs.length + ' <span class="diff d' + q.diff + '" style="padding:2px 10px;border-radius:99px;color:#111">' + q.diff + '</span></span>' +
      '<span class="muted">' + esc(q.subj) + ' · ' + esc(q.sub) + '</span><span class="pr-lives">' + lives + ' ✅ ' + P.ok + '</span></div>' +
      (SET.timer ? '<div class="pr-bar"><i id="bar" style="width:100%"></i></div>' : '') +
      '<div class="pr-q">' + esc(q.q) + (q.img ? '<img src="' + esc(q.img) + '" alt="">' : '') + '</div>' + ch +
      '<div id="res"></div></div><div class="pr-row"><button class="btn ghost" id="quit">그만하기</button></div></div>';
    $('app').querySelectorAll('[data-a]').forEach(function (b) { b.onclick = function () { judge(b.dataset.a, b); }; });
    if ($('send')) { $('send').onclick = function () { judge($('ans').value); }; $('ans').onkeydown = function (e) { if (e.key === 'Enter') judge($('ans').value); }; setTimeout(function () { $('ans') && $('ans').focus(); }, 50); }
    $('quit').onclick = function () { stopTimer(); finish(true); };
    if (SET.timer) startTimer(q.type === 'OX' || q.type === '객관식' ? 20 : 30);   // 글자를 쳐야 하는 단답은 10초 더
  }
  function startTimer(sec) {
    var end = Date.now() + sec * 1000;
    P.timer = setInterval(function () {
      var left = Math.max(0, end - Date.now());
      if ($('bar')) $('bar').style.width = (left / (sec * 1000) * 100) + '%';
      if (left <= 3000 && left > 0 && Math.floor(left / 1000) !== P.lastTick) { P.lastTick = Math.floor(left / 1000); SFX.tick(); }
      if (!left) judge($('ans') ? $('ans').value : '');   // 시간이 끝나면 쓰던 답을 그대로 낸다(다 쓰고 [내기]만 못 누른 답이 버려졌음)
    }, 200);
  }
  function stopTimer() { if (P && P.timer) { clearInterval(P.timer); P.timer = 0; } }

  function judge(a, btn) {
    if (P.done) return;
    P.done = true; stopTimer();
    var q = P.qs[P.i], ok = Bank.isRight(q, a);
    $('app').querySelectorAll('[data-a],#send,#ans').forEach(function (b) { b.disabled = true; });
    if (q.type === 'OX' || q.type === '객관식') {
      var right = q.type === 'OX' ? q.a.toUpperCase() : String(q.a).replace(/[^1-4]/g, '');
      $('app').querySelectorAll('[data-a]').forEach(function (b) { if (b.dataset.a === right) b.classList.add('right'); else if (b === btn) b.classList.add('wrong'); });
    }
    if (ok) { P.ok++; P.score += DPT[q.diff] || 1; SFX.go(); if (P.retry) noteDel(q.id); } else { P.miss.push(q); SFX.beep(); noteAdd(q.id); }
    var bellOut = !ok && SET.mode === 'bell' && !P.retry;
    var board = AV.answerBoard(q.type, q.type === '객관식' && a ? MARKS[+a - 1] : String(a || '').slice(0, 8), ok ? 'ok' : 'no');
    $('res').innerHTML = '<div class="pr-res">' + AV.svg({ g: SET.g, pose: ok ? 'cheer' : bellOut ? 'out' : 'show', face: ok ? 'happy' : 'sad', board: board }) +
      '<div class="msg">' + (ok ? '<b class="ok">⭕ 정답!</b>' : '<b class="no">' + (a ? '❌ 아쉬워요' : '⏰ 시간이 끝났어요') + '</b> 정답은 <b>' + esc(Bank.answerText(q)) + '</b>') +
      (q.exp ? '<br><span class="muted">' + esc(q.exp) + '</span>' : '') + '</div></div>' +
      '<div class="pr-row"><button class="btn gold" id="next">' + (bellOut ? '결과 보기' : P.i + 1 < P.qs.length ? '다음 문제 ▶' : '결과 보기') + '</button></div>';
    $('next').onclick = function () { P.done = false; if (bellOut || P.i + 1 >= P.qs.length) finish(false); else { P.i++; ask(); } };
    setTimeout(function () { $('next') && $('next').focus(); }, 50);
  }

  function finish(quit) {
    stopTimer(); P.over = true;
    var b = best(), bell = SET.mode === 'bell' && !P.retry, rec = false;
    if (!quit && !P.retry) {
      if (bell && P.ok > b.bell) { b.bell = P.ok; rec = true; }
      if (!bell && P.score > b.prac) { b.prac = P.score; rec = true; }
      store('gb_pr_best', b);
    }
    var allOk = P.ok === P.qs.length;
    if (allOk && !quit) { FX.confetti(220); SFX.go(); } else if (rec) FX.confetti(120);
    var title = allOk && !quit ? (bell ? '🔔 골든벨을 울렸어요!' : '모두 맞혔어요!') : bell ? P.ok + '문제 연속 정답!' : P.qs.length + '문제 중 ' + P.ok + '개 정답';
    $('app').innerHTML = '<div class="pr-play pr-end"><div class="pr-card pr-big">' + AV.svg({ g: SET.g, pose: allOk ? 'cheer' : 'show', face: allOk ? 'happy' : 'smile', board: { kind: 'text', text: bell ? P.ok + '연속' : P.score + '점' } }) +
      '<h2>' + title + '</h2>' + (!bell ? '<p>점수 <b>' + P.score + '</b>점 (하 1 · 중 2 · 상 3)</p>' : '') +
      (rec ? '<p>🏆 <b>내 최고 기록!</b></p>' : '') + '<p class="muted">혼자 연습은 기록만 남고 MKL은 쌓이지 않아요.</p></div>' +
      (P.miss.length ? '<div class="pr-card"><h3>📝 틀린 문제</h3><ol class="pr-miss">' + P.miss.map(function (q) { return '<li>' + esc(q.q) + '<br>정답 <span class="a">' + esc(Bank.answerText(q)) + '</span>' + (q.exp ? ' <span class="muted">— ' + esc(q.exp) + '</span>' : '') + '</li>'; }).join('') + '</ol></div>' : '') +
      '<div class="pr-row">' + (P.miss.length ? '<button class="btn gold" id="again">틀린 문제 다시 풀기</button>' : '') + '<button class="btn" id="new">새로 시작</button><button class="btn ghost" id="home">처음으로</button></div></div>';
    if ($('again')) $('again').onclick = function () { start(P.miss, P.note); };
    $('new').onclick = function () { start(); };
    $('home').onclick = home;
  }

  /* ⚔️ 1대1 대결(duel.js)이 쓰는 문: 처음 화면으로 · 고른 범위의 문제 · 설정 · 지금 푸는 중인지 · 풀던 판 멈추기(대결 신청을 받았을 때)
     · 범위 고르기 재료(groups·subLabel·save — 대결 들어갈 때 범위부터 고르는 화면이 같은 SET.subs 를 쓴다) */
  window.PR = { home: home, groups: groups, subLabel: subLabel, save: save, rangeHtml: rangeHtml, rangeBind: rangeBind, playing: function () { return !!(P && !P.over); }, stop: function () { stopTimer(); if (P) P.over = true; }, pool: function () { return ALL.filter(function (q) { return !SET.subs || SET.subs[subKey(q)] !== false; }); }, set: SET };
  home();
  if (window.Duel) Duel.boot();   // 친구 목록에 내가 보이고, 어느 화면에서든 대결 신청 알림을 받는다
})();
