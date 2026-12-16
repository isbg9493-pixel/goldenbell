/**
 * appkit.js — 자체개발앱 공용 도우미 (rules-card.js·hub-roster.js 처럼 여러 앱이 같은 파일을 쓴다)
 *
 *  ① 앱 안 확인 창   AK.confirm(글, {ok, cancel, danger}) → Promise<true|false>
 *                    AK.prompt(글, {value, placeholder, password, ok}) → Promise<글자|null>
 *                    AK.alert(글) → Promise
 *     브라우저 기본 창(confirm·prompt)은 아이패드에서 투박하고 전체 화면을 풀어 버려서 앱 안 창으로 통일했다.
 *     쓰는 쪽은  if (!await AK.confirm('지울까요?')) return;  — 그래서 그 함수는 async 여야 한다.
 *  ② 새 버전 알림    이 파일을 부른 주소의 ?v= 와 서버의 html 에 적힌 ?v= 를 견주어, 새 판이 올라왔으면
 *                    아래에 '새 버전이 나왔어요' 알약을 띄운다(누르면 새로 고침).
 *                    오래(5분 넘게) 덮어 두었다 다시 연 화면은 쓰던 글이 없을 때 저절로 새로 고친다.
 *                    <script src="js/appkit.js?v=…" data-fresh="off"> 로 끌 수 있다(개표방송처럼 방해하면 안 되는 화면).
 *  ③ 연결 끊김 띠    인터넷이 끊기면(navigator.onLine) 위에 띠. 앱이 AK.net(false, '글') 로 직접 알릴 수도 있다.
 *                    이미 자기 띠(#conn)가 있는 앱은 data-net="off".
 *
 *  시험용: window.__AK_AUTO = true(확인은 늘 '예', 입력은 기본값) 또는 함수(kind, msg, opt) → 값
 */
(function () {
  'use strict';
  if (window.AK) return;
  var me = document.currentScript, D = (me && me.dataset) || {};
  var MYV = ((me && me.src.match(/[?&]v=([0-9a-zA-Z]+)/)) || [])[1] || '';

  /* ───────── 모양 (앱마다 색을 맞추려면 :root 에 --ak-main 을 정한다) ───────── */
  var css = '' +
    '.ak-bg{position:fixed;inset:0;z-index:99990;background:rgba(15,20,35,.45);display:flex;align-items:center;justify-content:center;padding:16px;animation:akf .15s}' +
    '.ak-box{background:#fff;color:#1b1f3b;border-radius:18px;max-width:420px;width:100%;padding:22px 20px 16px;box-shadow:0 18px 50px rgba(0,0,0,.3);font-family:inherit;animation:akp .18s}' +
    '.ak-msg{font-size:17px;line-height:1.55;white-space:pre-wrap;word-break:keep-all;overflow-wrap:anywhere;margin:0 0 16px;font-weight:600}' +
    '.ak-in{width:100%;box-sizing:border-box;font:inherit;font-size:17px;padding:12px 14px;border:2px solid #cfd5e3;border-radius:12px;margin:0 0 16px;background:#fff;color:#1b1f3b}' +
    '.ak-in:focus{outline:3px solid var(--ak-main,#2f6fed);outline-offset:1px;border-color:transparent}' +
    '.ak-row{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap}' +
    '.ak-btn{font:inherit;font-size:16px;font-weight:700;min-height:48px;min-width:92px;padding:0 18px;border-radius:12px;border:2px solid #cfd5e3;background:#fff;color:#1b1f3b;cursor:pointer}' +
    '.ak-btn.ok{background:var(--ak-main,#2f6fed);border-color:var(--ak-main,#2f6fed);color:#fff}' +
    '.ak-btn.ok.danger{background:#d93838;border-color:#d93838}' +
    '.ak-btn:focus-visible{outline:3px solid #1b1f3b;outline-offset:2px}' +
    '.ak-pill{position:fixed;left:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:99980;font:inherit;font-size:14px;font-weight:700;background:#1b1f3b;color:#fff;border:0;border-radius:999px;padding:10px 16px;box-shadow:0 6px 20px rgba(0,0,0,.3);cursor:pointer;max-width:calc(100vw - 24px)}' +
    '.ak-net{position:fixed;left:0;right:0;top:0;z-index:99985;background:#d93838;color:#fff;text-align:center;font-weight:800;font-size:14px;padding:7px 10px;transform:translateY(-100%);transition:transform .3s}' +
    '.ak-net.on{transform:none}' +
    '@keyframes akf{from{opacity:0}}@keyframes akp{from{transform:translateY(10px) scale(.97);opacity:0}}' +
    '@media (max-width:560px){.ak-pill{bottom:calc(var(--ak-pill-bottom,76px) + env(safe-area-inset-bottom,0px))}.ak-bg{align-items:flex-end;padding:0}.ak-box{max-width:none;border-radius:18px 18px 0 0;padding-bottom:calc(16px + env(safe-area-inset-bottom,0px))}.ak-row .ak-btn{flex:1}}' +
    '@media (prefers-reduced-motion:reduce){.ak-bg,.ak-box{animation:none}.ak-net{transition:none}}';
  function ready(fn) { if (document.body) fn(); else document.addEventListener('DOMContentLoaded', fn); }
  ready(function () { var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st); });

  /* ───────── ① 확인 창 ───────── */
  var open = 0;
  function dialog(kind, msg, opt) {
    opt = opt || {};
    var auto = window.__AK_AUTO;
    if (auto) {
      var r = typeof auto === 'function' ? auto(kind, msg, opt) : (kind === 'prompt' ? (opt.value != null ? String(opt.value) : '') : true);
      return Promise.resolve(kind === 'alert' ? undefined : r);
    }
    return new Promise(function (res) {
      var bg = document.createElement('div'); bg.className = 'ak-bg'; bg.setAttribute('role', 'dialog'); bg.setAttribute('aria-modal', 'true');
      var box = document.createElement('div'); box.className = 'ak-box';
      var p = document.createElement('p'); p.className = 'ak-msg'; p.textContent = String(msg == null ? '' : msg); box.appendChild(p);
      var inp = null;
      if (kind === 'prompt') {
        inp = document.createElement('input'); inp.className = 'ak-in'; inp.type = opt.password ? 'password' : 'text';
        inp.value = opt.value != null ? String(opt.value) : ''; if (opt.placeholder) inp.placeholder = opt.placeholder;
        if (opt.maxLength) inp.maxLength = opt.maxLength;
        inp.autocomplete = 'off'; inp.setAttribute('autocapitalize', 'off'); inp.spellcheck = false;
        box.appendChild(inp);
      }
      var row = document.createElement('div'); row.className = 'ak-row';
      var no = null;
      if (kind !== 'alert') { no = document.createElement('button'); no.type = 'button'; no.className = 'ak-btn no'; no.textContent = opt.cancel || '취소'; row.appendChild(no); }
      var ok = document.createElement('button'); ok.type = 'button'; ok.className = 'ak-btn ok' + (opt.danger ? ' danger' : ''); ok.textContent = opt.ok || '확인'; row.appendChild(ok);
      box.appendChild(row); bg.appendChild(box);
      var before = document.activeElement;
      function done(v) {
        document.removeEventListener('keydown', key, true); bg.remove(); open--;
        try { if (before && before.focus) before.focus(); } catch (e) {}
        res(v);
      }
      function key(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(kind === 'confirm' ? false : kind === 'prompt' ? null : undefined); }
        else if (e.key === 'Enter' && (kind !== 'confirm' || document.activeElement === ok)) { e.preventDefault(); e.stopPropagation(); ok.click(); }
        else if (e.key === 'Tab') {   // 창 안에서만 돌게
          var f = [inp, no, ok].filter(Boolean), i = f.indexOf(document.activeElement);
          e.preventDefault(); f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus();
        } else e.stopPropagation();   // 뒤 화면의 단축키(게임 진행 등)가 눌리지 않게
      }
      ok.onclick = function () { done(kind === 'confirm' ? true : kind === 'prompt' ? inp.value : undefined); };
      if (no) no.onclick = function () { done(kind === 'confirm' ? false : null); };
      document.addEventListener('keydown', key, true);
      ready(function () {
        (document.fullscreenElement || document.body).appendChild(bg); open++;   // 전체 화면 중이면 그 안에(안 그러면 안 보임)
        (inp || (opt.danger ? no : ok) || ok).focus(); if (inp) inp.select();
      });
    });
  }

  /* ───────── ③ 연결 끊김 띠 ───────── */
  var netEl = null, netApp = true, netT = 0;
  function netDraw(text) {
    var bad = !navigator.onLine || !netApp;
    clearTimeout(netT);
    netT = setTimeout(function () {   // 잠깐 끊겼다 붙는 것은 알리지 않는다
      ready(function () {
        if (!netEl) { netEl = document.createElement('div'); netEl.className = 'ak-net'; netEl.setAttribute('role', 'status'); document.body.appendChild(netEl); }
        netEl.textContent = text || (!navigator.onLine ? '📡 인터넷이 끊겼어요. 다시 이어지면 저절로 보내요.' : '📡 서버와 연결이 끊겼어요. 잠시 기다려 주세요.');
        netEl.classList.toggle('on', bad);
      });
    }, bad ? 1500 : 0);
  }
  if (D.net !== 'off') {
    window.addEventListener('offline', function () { netDraw(); });
    window.addEventListener('online', function () { netDraw(); });
  }

  /* ───────── ② 새 버전 알림 ───────── */
  var pill = null, newV = '', lastAct = Date.now(), hidAt = 0;
  ['pointerdown', 'keydown'].forEach(function (ev) { document.addEventListener(ev, function () { lastAct = Date.now(); }, true); });
  function busy() {
    var a = document.activeElement, tag = a && a.tagName;
    if (open) return true;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (a && a.isContentEditable)) return true;
    if (document.querySelector('.modal-bg, .modal, dialog[open], [aria-modal="true"]')) return true;   // 앱의 창이 열려 있으면(쓰는 중일 수 있다)
    try { if (typeof window.AKBusy === 'function' && window.AKBusy()) return true; } catch (e) {}
    return false;
  }
  function reload() {
    try { sessionStorage.setItem('ak_fresh', newV + '|' + Date.now()); } catch (e) {}
    location.reload();
  }
  function showPill() {
    if (pill || !newV) return;
    ready(function () {
      pill = document.createElement('button'); pill.type = 'button'; pill.className = 'ak-pill';
      pill.textContent = '🔄 새 버전이 나왔어요 · 눌러서 새로 고침';
      pill.onclick = reload; document.body.appendChild(pill);
    });
  }
  function check() {
    if (!MYV || D.fresh === 'off' || newV || document.hidden || !navigator.onLine) return;
    var u = location.pathname.replace(/\/$/, '/index.html');
    fetch(u + '?fresh=' + Math.floor(Date.now() / 60000), { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (t) {
      var m = t.match(/appkit\.js\?v=([0-9a-zA-Z]+)/); if (!m || m[1] === MYV || !(m[1] > MYV)) return;
      var was = ''; try { was = sessionStorage.getItem('ak_fresh') || ''; } catch (e) {}
      // 방금 이 버전으로 새로 고쳤는데도 옛 판이면(서버가 아직 옛 파일을 줌) 3분은 다시 권하지 않는다 — 새로 고침이 되풀이되지 않게
      if (was.split('|')[0] === m[1] && Date.now() - Number(was.split('|')[1]) < 180000) return;
      newV = m[1]; showPill();
    }).catch(function () {});
  }
  if (MYV && D.fresh !== 'off') {
    setTimeout(check, 20000);
    setInterval(check, 5 * 60000);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { hidAt = Date.now(); return; }
      var away = hidAt ? Date.now() - hidAt : 0;
      if (newV && away > 5 * 60000 && !busy()) return reload();   // 오래 덮어 둔 화면 → 조용히 새 판으로
      if (!newV) { check(); if (away > 5 * 60000) setTimeout(function () { if (newV && !busy() && Date.now() - lastAct > 2500) reload(); }, 3000); }
    });
  }

  window.AK = {
    version: MYV,
    confirm: function (msg, opt) { return dialog('confirm', msg, opt); },
    prompt: function (msg, opt) { return dialog('prompt', msg, typeof opt === 'string' ? { value: opt } : opt); },
    alert: function (msg, opt) { return dialog('alert', msg, opt); },
    /** 앱이 직접 알리는 연결 상태: AK.net(false) = 끊김 띠, AK.net(true) = 내림 */
    net: function (ok, text) { netApp = !!ok; netDraw(text); },
    checkFresh: check
  };
})();
