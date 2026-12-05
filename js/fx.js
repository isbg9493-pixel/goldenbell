/**
 * 도전! 역사 골든벨 — 공통 도구 (진행·학생 화면이 함께 쓴다)
 *
 * 원본 GAS 판에서 그대로 가져온 것: bellSVG(종 그림), SFX(효과음), FX(빵파레·꽃가루), esc
 * Firebase 판에서 새로 생긴 것   : fbReady(연결 완료 신호), sNow(서버 시계), setConn(연결 표시), fbFail(연결 실패 화면)
 */
'use strict';

/* ── 시작 신호: fb.js(모듈)가 연결을 마치면 풀린다 ── */
var fbReady = new Promise(function (res, rej) { window.__fbResolve = res; window.__fbReject = rej; });
function sNow() { return window.FB ? window.FB.now() : Date.now(); }
function setConn(ok) { var c = document.getElementById('conn'); if (c) c.classList.toggle('bad', !ok); }
window.setConn = setConn;

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function $(id) { return document.getElementById(id); }
function store(k, v) {
  try {
    if (v === undefined) { var s = localStorage.getItem(k); return s == null ? null : JSON.parse(s); }
    if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v));
  } catch (e) { return null; }
}
function toast(msg, ms) {
  var t = $('toast'); if (!t) return;
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(t._h); t._h = setTimeout(function () { t.classList.add('hidden'); }, ms || 3200);
}
/* Firebase는 배열을 객체로 돌려주기도 하고 빈 칸을 지운다 → 항상 배열로 */
function arr(x) {
  if (!x) return [];
  if (Array.isArray(x)) return x.filter(function (v) { return v != null; });
  return Object.keys(x).sort(function (a, b) { return a - b; }).map(function (k) { return x[k]; });
}

/** Firebase 연결 실패 화면 (주소에 연결 정보가 없거나, 설정 단계가 빠졌을 때) */
function fbFail(err, root) {
  var code = String(err && (err.code || err.message) || err);
  var msg = code === 'NO_CONFIG'
    ? '이 주소에는 Firebase 연결 정보가 없어요. 선생님 화면의 QR이나 주소로 다시 들어와 주세요. (선생님이라면 setup.html에서 연결부터 해 주세요)'
    : /operation-not-allowed|admin-restricted/.test(code)
      ? 'Firebase에서 "익명 로그인"이 꺼져 있어요. 설정 안내 2단계를 확인해 주세요.'
      : '연결하지 못했어요 (' + code + '). 인터넷을 확인하고 새로고침해 주세요.';
  (root || document.body).innerHTML = '<div class="fail"><div>' + bellSVG(120) + '</div><h2>연결할 수 없어요</h2><p>' + esc(msg) + '</p>' +
    '<button class="btn gold" onclick="location.reload()">새로고침</button></div>';
}

/* ── 종 그림 ── */
var _bellN = 0;
function bellSVG(size) {
  var gid = 'bellg' + (++_bellN);
  return '<span class="bellwrap ring"><svg width="' + size + '" height="' + size + '" viewBox="0 0 200 200">' +
    '<defs><linearGradient id="' + gid + '" x1="0" x2="1"><stop offset="0" stop-color="#b8860b"/><stop offset=".35" stop-color="#ffe680"/><stop offset=".6" stop-color="#ffc928"/><stop offset="1" stop-color="#a86f00"/></linearGradient></defs>' +
    '<rect x="92" y="4" width="16" height="22" rx="6" fill="#c9971c"/>' +
    '<path d="M100 22c-38 0-58 30-60 70-1 24-6 40-22 56h164c-16-16-21-32-22-56-2-40-22-70-60-70z" fill="url(#' + gid + ')" stroke="#8a5a00" stroke-width="3"/>' +
    '<rect x="14" y="146" width="172" height="16" rx="8" fill="#e0a514" stroke="#8a5a00" stroke-width="3"/>' +
    '<path d="M64 70c6-22 20-34 34-36" stroke="#fff6c8" stroke-width="8" fill="none" stroke-linecap="round" opacity=".7"/>' +
    '<g class="clap"><line x1="100" y1="150" x2="100" y2="172" stroke="#8a5a00" stroke-width="5"/><circle cx="100" cy="178" r="12" fill="#ffcf3a" stroke="#8a5a00" stroke-width="3"/></g>' +
    '</svg></span>';
}

/* ── 효과음 (Web Audio로 직접 만든다. 음원 파일 없음) ── */
var SFX = (function () {
  var ctx = null, muted = false;
  function ac() { if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } if (ctx && ctx.state === 'suspended') ctx.resume(); return ctx; }
  function tone(freq, start, dur, type, vol, slide) {
    var c = ac(); if (!c || muted) return;
    var t = c.currentTime + start;
    var o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    f.type = 'lowpass'; f.frequency.value = type === 'sawtooth' ? 2400 : 8000;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); f.connect(g); g.connect(c.destination);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(start, dur, vol) {
    var c = ac(); if (!c || muted) return;
    var len = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var s = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 900; s.buffer = buf; g.gain.value = vol || 0.25;
    s.connect(f); f.connect(g); g.connect(c.destination); s.start(c.currentTime + start);
  }
  function brass(notes) { notes.forEach(function (n) { tone(n[0], n[1], n[2], 'sawtooth', 0.12); tone(n[0] * 2, n[1], n[2], 'square', 0.03); }); }
  return {
    unlock: ac,
    setMute: function (m) { muted = m; }, isMuted: function () { return muted; },
    tick: function () { tone(1200, 0, 0.05, 'square', 0.06); },
    beep: function () { tone(880, 0, 0.18, 'square', 0.12); },
    go: function () { tone(1320, 0, 0.35, 'square', 0.14); },
    submit: function () { tone(660, 0, 0.08, 'sine', 0.15); tone(990, 0.07, 0.12, 'sine', 0.15); },
    correct: function () { tone(1047, 0, 0.35, 'triangle', 0.25); tone(1319, 0.14, 0.5, 'triangle', 0.25); tone(1568, 0.28, 0.6, 'triangle', 0.2); },
    wrong: function () { tone(220, 0, 0.5, 'sawtooth', 0.15, 110); tone(207, 0.05, 0.5, 'square', 0.06, 100); },
    drumroll: function (sec) { var n = Math.floor((sec || 1.4) / 0.05); for (var i = 0; i < n; i++) noise(i * 0.05, 0.05, 0.08 + 0.12 * i / n); noise(n * 0.05, 0.35, 0.4); },
    timeup: function () { tone(523, 0, 0.25, 'square', 0.15); tone(392, 0.25, 0.25, 'square', 0.15); tone(262, 0.5, 0.6, 'square', 0.15); },
    fanfare: function () {
      var C2 = 1046.5, E = 659.25, G = 783.99;
      brass([[G, 0, .13], [G, .14, .13], [G, .28, .13], [C2, .42, .9], [E, .42, .9], [G, 1.0, .18], [C2, 1.2, 1.2], [E, 1.2, 1.2], [G / 2, 1.2, 1.2]]);
    },
    bell: function (times) {
      var c = ac(); if (!c || muted) return;
      var partials = [[1, 0.5], [2.0, 0.25], [2.4, 0.18], [3.0, 0.12], [4.2, 0.08], [5.4, 0.05]];
      for (var k = 0; k < (times || 3); k++) {
        partials.forEach(function (p) {
          var t = c.currentTime + k * 0.9, o = c.createOscillator(), g = c.createGain();
          o.frequency.value = 523 * p[0]; o.type = 'sine';
          g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(p[1] * 0.5, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
          o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 2.7);
        });
      }
    },
    revive: function () { [523, 659, 784, 1047, 1319].forEach(function (f, i) { tone(f, i * 0.07, 0.25, 'triangle', 0.18); }); }
  };
})();

/* ── 꽃가루·불꽃 ── */
var FX = (function () {
  var cv = document.getElementById('fxCanvas'), cx = cv.getContext('2d');
  var parts = [], running = false;
  function size() { cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio; }
  addEventListener('resize', size); size();
  var colors = ['#ffd54a', '#ff6b8a', '#4fc3f7', '#2fd47c', '#ffffff', '#f4a920', '#b388ff'];
  function loop() {
    cx.clearRect(0, 0, cv.width, cv.height);
    parts = parts.filter(function (p) { return p.life > 0; });
    parts.forEach(function (p) {
      p.vy += p.g; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life--;
      cx.save(); cx.translate(p.x, p.y); cx.rotate(p.rot); cx.globalAlpha = Math.min(1, p.life / 40);
      cx.fillStyle = p.c;
      if (p.shape) cx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); else { cx.beginPath(); cx.arc(0, 0, p.s / 3, 0, 7); cx.fill(); }
      cx.restore();
    });
    if (parts.length) requestAnimationFrame(loop); else { running = false; cx.clearRect(0, 0, cv.width, cv.height); }
  }
  function start() { if (!running) { running = true; requestAnimationFrame(loop); } }
  function d() { return devicePixelRatio; }
  var api = {
    confetti: function (n) { for (var i = 0; i < (n || 180); i++) parts.push({ x: Math.random() * cv.width, y: -20 * d() - Math.random() * cv.height * 0.5, vx: (Math.random() - .5) * 4 * d(), vy: (2 + Math.random() * 3) * d(), g: 0.05 * d(), rot: Math.random() * 6, vr: (Math.random() - .5) * .3, s: (8 + Math.random() * 8) * d(), c: colors[i % colors.length], life: 260 + Math.random() * 120, shape: 1 }); start(); },
    burst: function (x, y, n) {
      x = (x == null ? cv.width / 2 : x * d()); y = (y == null ? cv.height / 2 : y * d());
      for (var i = 0; i < (n || 90); i++) {
        var a = Math.random() * Math.PI * 2, sp = (3 + Math.random() * 7) * d();
        parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 0.12 * d(), rot: 0, vr: .2, s: (6 + Math.random() * 6) * d(), c: colors[i % colors.length], life: 70 + Math.random() * 50, shape: i % 2 });
      }
      start();
    },
    fireworks: function (times) { for (var k = 0; k < (times || 5); k++) setTimeout(function () { api.burst(innerWidth * (.15 + Math.random() * .7), innerHeight * (.15 + Math.random() * .4), 110); SFX.tick(); }, k * 420); }
  };
  return api;
})();

/* ── 점수·팀 순위 (진행·학생 화면이 같은 계산을 쓴다) ── */
var PTS = { 하: 1, 중: 2, 상: 3 };
var TEAM_COLORS = ['#ff6b6b', '#4fc3f7', '#ffd54a', '#2fd47c', '#b388ff', '#ff9f43', '#f78fb3', '#7bed9f'];
/** 팀 순위표: [{id,name,color,avg,sum,n}] 평균 높은 순 */
function standingsOf(teams, roster, stats) {
  var list = Object.keys(teams || {}).map(function (tid) {
    var t = teams[tid], ms = Object.keys(roster || {}).filter(function (u) { return stats && stats[u] && stats[u].t === tid; });
    var sum = ms.reduce(function (a, u) { return a + (stats[u].sc || 0); }, 0);
    return { id: tid, name: t.name, color: t.color, o: t.o || 0, n: ms.length, sum: sum, avg: ms.length ? Math.round(sum / ms.length * 10) / 10 : 0 };
  });
  return list.sort(function (a, b) { return b.avg - a.avg || b.sum - a.sum || a.o - b.o; });
}
function tRank(list, t) { return 1 + list.filter(function (x) { return x.avg > t.avg; }).length; }
