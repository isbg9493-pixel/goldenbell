/**
 * 도전! 골든벨 — 참가자 캐릭터 (진행·학생 화면이 함께 쓴다)
 *
 * 노란 골든벨 모자 + 남색 교복 + 책상다리로 앉아 보드판을 든 모습을 SVG로 그린다.
 * 그림 파일이 아니라 코드로 그리는 까닭: 보드판에 학생마다 다른 답을 써 넣고, 표정·자세·모자 색을 바꾸려고.
 *
 * avatarSVG({
 *   g:     'm' | 'f'                     남학생 / 여학생 모습
 *   pose:  'show' | 'cheer' | 'out'      보드판 가슴 앞 / 두 팔 들고 환호(보드판 머리 위) / 탈락(회색, 보드판 내림)
 *   face:  'smile' | 'happy' | 'sad' | 'think'
 *   board: {text, kind:'ox'|'mc'|'text'|'mark'|'blank', state:'ok'|'no'|''}
 *   cap:   모자 색 (팀전이면 팀 색)
 * })
 */
'use strict';
var AV = (function () {
  /* 2026-12-11 다시 그림: 같은 모습(노란 골든벨 모자·남색 교복·책상다리)에 명암·반짝임·손가락·눈빛을 더했다.
     그러데이션(id 가 필요함)은 쓰지 않는다 — 한 화면에 서른 명이 그려지므로 '어두운 색 조각 + 밝은 색 조각'을 겹쳐 입체감을 낸다. */
  var INK = '#1b1f33', SKIN = '#ffe2cc', SKIN_SH = '#f6c3a4', NAVY = '#2c4080', NAVY_SH = '#1f2e60', NAVY_HI = '#3d55a6',
    PANTS = '#343f5e', PANTS_SH = '#262f49', SHIRT = '#f4f8ff', RED = '#d63a48', RED_SH = '#a82634', GOLD = '#ffd23f';
  var HAIRS = { m: ['#3a2a24', '#5a4238'], f: ['#5b3626', '#80533c'] };

  function shade(hex, k) {   // 색을 어둡게(k<1)·밝게(k>1)
    var n = parseInt(String(hex).replace('#', ''), 16); if (isNaN(n)) return '#c9302c';
    var f = function (v) { return Math.max(0, Math.min(255, Math.round(k <= 1 ? v * k : v + (255 - v) * (k - 1)))); };
    var r = f((n >> 16) & 255), g = f((n >> 8) & 255), b = f(n & 255);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }
  function e(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var OUT = ' stroke="' + INK + '" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"';

  /* ── 부분 그림 ── */
  function legs() {
    var leg = function (m) {   // m = 1 왼쪽, -1 오른쪽 (가운데 x=100 을 기준으로 뒤집음)
      var X = function (x) { return 100 + m * (x - 100); };
      return '<path d="M' + X(100) + ' 224 C' + X(80) + ' 220 ' + X(46) + ' 224 ' + X(33) + ' 239 C' + X(28) + ' 252 ' + X(44) + ' 261 ' + X(63) + ' 259 C' + X(79) + ' 257 ' + X(93) + ' 251 ' + X(100) + ' 246 Z" fill="' + PANTS + '"' + OUT + '/>' +
        '<path d="M' + X(40) + ' 247 C' + X(52) + ' 255 ' + X(76) + ' 254 ' + X(96) + ' 244" fill="none" stroke="' + PANTS_SH + '" stroke-width="5" stroke-linecap="round" opacity=".8"/>' +
        '<path d="M' + X(58) + ' 230 C' + X(68) + ' 227 ' + X(80) + ' 227 ' + X(90) + ' 229" fill="none" stroke="#4b5878" stroke-width="3" stroke-linecap="round"/>' +
        // 실내화: 흰 몸 + 앞코 + 밑창
        '<path d="M' + X(92) + ' 250 C' + X(93) + ' 259 ' + X(86) + ' 265 ' + X(76) + ' 265 C' + X(64) + ' 265 ' + X(58) + ' 259 ' + X(60) + ' 252 C' + X(68) + ' 246 ' + X(84) + ' 245 ' + X(92) + ' 250 Z" fill="#ffffff"' + OUT + '/>' +
        '<path d="M' + X(61) + ' 258 C' + X(68) + ' 262 ' + X(84) + ' 262 ' + X(91) + ' 257" fill="none" stroke="#aab4cc" stroke-width="3" stroke-linecap="round"/>' +
        '<path d="M' + X(72) + ' 249 C' + X(74) + ' 252 ' + X(74) + ' 255 ' + X(72) + ' 258" fill="none" stroke="#c5cde0" stroke-width="2" stroke-linecap="round"/>';
    };
    return '<ellipse cx="100" cy="262" rx="70" ry="7" fill="#000" opacity=".18"/>' + leg(1) + leg(-1);
  }
  function torso(g) {
    var s = '<path d="M57 170 C61 158 80 153 100 153 C120 153 139 158 143 170 L149 228 C130 237 70 237 51 228 Z" fill="' + NAVY + '"' + OUT + '/>' +
      // 옷 명암: 아래쪽 어둡게, 어깨에 밝은 선
      '<path d="M54 214 C74 224 126 224 146 214 L148 227 C130 235 70 235 52 227 Z" fill="' + NAVY_SH + '" opacity=".85"/>' +
      '<path d="M66 163 C74 159 82 157 90 157" fill="none" stroke="' + NAVY_HI + '" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M134 163 C126 159 118 157 110 157" fill="none" stroke="' + NAVY_HI + '" stroke-width="3" stroke-linecap="round"/>' +
      // 셔츠 깃과 재킷 깃
      '<path d="M84 154 L100 190 L116 154 C110 151 90 151 84 154 Z" fill="' + SHIRT + '"' + OUT + '/>' +
      '<path d="M84 154 L92 166 L100 158 L108 166 L116 154" fill="none" stroke="#b9c8e6" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M84 154 L78 172 L100 196 L100 190 Z" fill="' + NAVY_HI + '"' + OUT + '/>' +
      '<path d="M116 154 L122 172 L100 196 L100 190 Z" fill="' + NAVY_HI + '"' + OUT + '/>' +
      // 가슴 배지(작은 금빛 종) + 단추
      '<circle cx="126" cy="186" r="5" fill="' + GOLD + '" stroke="#9a6a00" stroke-width="1.6"/><circle cx="124.6" cy="184.6" r="1.4" fill="#fff8d8"/>' +
      '<circle cx="100" cy="206" r="2.6" fill="' + GOLD + '" stroke="#9a6a00" stroke-width="1.2"/><circle cx="100" cy="218" r="2.6" fill="' + GOLD + '" stroke="#9a6a00" stroke-width="1.2"/>';
    if (g === 'f') {
      s += '<path d="M100 166 L86 158 C84 164 84 170 87 175 Z" fill="' + RED + '"' + OUT + '/><path d="M100 166 L114 158 C116 164 116 170 113 175 Z" fill="' + RED + '"' + OUT + '/>' +
        '<path d="M97 168 L93 182 L100 178 L107 182 L103 168 Z" fill="' + RED_SH + '"' + OUT + '/>' +
        '<circle cx="100" cy="166" r="4" fill="' + RED + '"' + OUT + '/><circle cx="98.8" cy="164.8" r="1.2" fill="#ff9aa4"/>';
    } else {
      s += '<path d="M96 159 h8 l2 6 l-4 5 h-4 l-4 -5 z" fill="' + RED + '"' + OUT + '/>' +
        '<path d="M98 170 h4 l4 17 l-6 7 l-6 -7 z" fill="' + RED + '"' + OUT + '/><path d="M100 172 l3 14 l-3 4 z" fill="' + RED_SH + '"/>';
    }
    return s;
  }
  function hairBack(g) {   // 얼굴 뒤에 깔리는 머리 (여학생: 양 갈래)
    if (g !== 'f') return '';
    var H = HAIRS.f, tail = function (m) {
      var X = function (x) { return 100 + m * (x - 100); };
      return '<path d="M' + X(62) + ' 102 C' + X(46) + ' 116 ' + X(40) + ' 140 ' + X(48) + ' 160 C' + X(52) + ' 168 ' + X(62) + ' 168 ' + X(66) + ' 160 C' + X(70) + ' 150 ' + X(64) + ' 142 ' + X(66) + ' 130 C' + X(67) + ' 120 ' + X(70) + ' 112 ' + X(72) + ' 106 Z" fill="' + H[0] + '"' + OUT + '/>' +
        '<path d="M' + X(52) + ' 126 C' + X(49) + ' 138 ' + X(50) + ' 150 ' + X(55) + ' 158" fill="none" stroke="' + H[1] + '" stroke-width="3" stroke-linecap="round"/>' +
        // 머리끈 리본
        '<path d="M' + X(60) + ' 116 l' + (-m * 9) + ' -6 l' + (m * 1) + ' 11 z M' + X(60) + ' 116 l' + (m * 8) + ' -7 l' + (m * 1) + ' 11 z" fill="' + RED + '" stroke="' + INK + '" stroke-width="2" stroke-linejoin="round"/><circle cx="' + X(60) + '" cy="116" r="3" fill="' + RED_SH + '" stroke="' + INK + '" stroke-width="1.6"/>';
    };
    return tail(1) + tail(-1);
  }
  function eye(cx, cy, lash, dx) {
    dx = dx || 0;
    return '<ellipse cx="' + cx + '" cy="' + cy + '" rx="5.4" ry="6.8" fill="' + INK + '"/>' +
      '<ellipse cx="' + (cx + dx) + '" cy="' + (cy + 1.6) + '" rx="3.4" ry="4" fill="#7a4a2a"/>' +
      '<circle cx="' + (cx - 1.8 + dx) + '" cy="' + (cy - 2.6) + '" r="2.1" fill="#fff"/><circle cx="' + (cx + 2 + dx) + '" cy="' + (cy + 2.6) + '" r="1" fill="#fff" opacity=".9"/>' +
      (lash ? '<path d="M' + (cx + lash * 4.6) + ' ' + (cy - 4.6) + ' l' + (lash * 4) + ' -3 M' + (cx + lash * 5.4) + ' ' + (cy - 1.6) + ' l' + (lash * 4) + ' -1" stroke="' + INK + '" stroke-width="1.8" stroke-linecap="round"/>' : '');
  }
  function head(g, face, cap) {
    var H = HAIRS[g], L = g === 'f';
    var s = '<path d="M91 140 h18 v15 c-5 4 -13 4 -18 0 z" fill="' + SKIN + '"' + OUT + '/><path d="M91 147 c5 4 13 4 18 0 v-5 h-18 z" fill="' + SKIN_SH + '"/>' +
      // 귀
      '<ellipse cx="60" cy="118" rx="8" ry="9.5" fill="' + SKIN + '"' + OUT + '/><path d="M58 114 c3 2 3 6 0 8" fill="none" stroke="' + SKIN_SH + '" stroke-width="2" stroke-linecap="round"/>' +
      '<ellipse cx="140" cy="118" rx="8" ry="9.5" fill="' + SKIN + '"' + OUT + '/><path d="M142 114 c-3 2 -3 6 0 8" fill="none" stroke="' + SKIN_SH + '" stroke-width="2" stroke-linecap="round"/>' +
      // 얼굴 + 모자 그늘
      '<path d="M100 74 C124 74 140 92 140 114 C140 136 124 150 100 150 C76 150 60 136 60 114 C60 92 76 74 100 74 Z" fill="' + SKIN + '"' + OUT + '/>' +
      '<path d="M62 104 C80 110 120 110 138 104 L138 98 L62 98 Z" fill="' + SKIN_SH + '" opacity=".75"/>';
    // 모자 아래로 보이는 앞머리 (+ 윤기)
    s += L
      ? '<path d="M62 98 C62 112 68 120 75 113 C79 121 88 118 93 108 C98 118 110 121 119 112 C124 120 131 118 134 110 C137 106 138 102 138 98 Z" fill="' + H[0] + '"' + OUT + '/><path d="M72 103 c3 4 7 5 11 3 M104 103 c4 4 9 5 13 2" fill="none" stroke="' + H[1] + '" stroke-width="2.6" stroke-linecap="round"/>'
      : '<path d="M62 98 C63 108 67 114 72 107 C76 114 84 114 89 105 C94 112 104 112 110 103 C116 111 125 111 131 104 C134 108 137 104 138 98 Z" fill="' + H[0] + '"' + OUT + '/><path d="M76 102 c3 3 6 4 9 2 M112 102 c3 3 7 3 10 1" fill="none" stroke="' + H[1] + '" stroke-width="2.6" stroke-linecap="round"/>' +
        '<path d="M60 104 c-1 6 0 10 2 13 M140 104 c1 6 0 10 -2 13" fill="none" stroke="' + H[0] + '" stroke-width="5" stroke-linecap="round"/>';
    // 볼
    s += '<ellipse cx="76" cy="132" rx="8" ry="5" fill="#ff9d9d" opacity=".75"/><ellipse cx="124" cy="132" rx="8" ry="5" fill="#ff9d9d" opacity=".75"/>' +
      '<path d="M71 131 l3 2 M75 130 l3 2 M121 132 l3 -2 M125 133 l3 -2" stroke="#ff7d86" stroke-width="1.4" stroke-linecap="round" opacity=".8"/>';
    // 눈·눈썹·입
    var brow = function (d) { return '<path d="' + d + '" stroke="' + H[0] + '" stroke-width="3" fill="none" stroke-linecap="round"/>'; };
    if (face === 'sad') {
      s += brow('M77 113 q6 -5 13 -2 M123 113 q-6 -5 -13 -2') + eye(84, 123, L ? -1 : 0) + eye(116, 123, L ? 1 : 0) +
        '<path d="M90 141 q10 -8 20 0" stroke="' + INK + '" stroke-width="3" fill="none" stroke-linecap="round"/>' +
        '<path d="M126 127 c4 6 5 10 1 12 c-4 -1 -4 -6 -1 -12 z" fill="#8fd0ff" stroke="#4fa8e8" stroke-width="1.2"/>';
    } else if (face === 'think') {
      s += brow('M77 112 q6 -3 13 0 M110 110 q7 -4 13 0') + eye(84, 122, L ? -1 : 0, 1.4) + eye(116, 122, L ? 1 : 0, 1.4) +
        '<ellipse cx="103" cy="139" rx="3.6" ry="3" fill="#b8323f" stroke="' + INK + '" stroke-width="2.2"/>';
    } else if (face === 'happy') {
      s += '<path d="M77 124 q7 -9 14 0 M109 124 q7 -9 14 0" stroke="' + INK + '" stroke-width="3.4" fill="none" stroke-linecap="round"/>' +
        '<path d="M86 132 C90 148 110 148 114 132 Z" fill="#b8323f"' + OUT + '/><path d="M91 141 C96 146 104 146 109 141 C104 138 96 138 91 141 Z" fill="#ff8fa0"/>' +
        '<path d="M88 133 h24 v2.5 c-8 1.5 -16 1.5 -24 0 z" fill="#fff"/>';
    } else {
      s += eye(84, 122, L ? -1 : 0) + eye(116, 122, L ? 1 : 0) +
        '<path d="M90 135 C94 144 106 144 110 135 Z" fill="#fff"' + OUT + '/><path d="M94 139.5 C98 142 102 142 106 139.5" fill="none" stroke="#ff8fa0" stroke-width="2.4" stroke-linecap="round"/>';
    }
    // 모자 (골든벨 모자): 몸통 + 밝은 면 + 띠 + 챙 + 꼭지 + 종 무늬
    var c = cap || GOLD, cd = shade(c, 0.74), cl = shade(c, 1.45);
    s += '<path d="M61 100 C58 68 77 51 100 51 C123 51 142 68 139 100 Z" fill="' + c + '"' + OUT + '/>' +
      '<path d="M70 86 C70 68 82 58 96 56 C84 62 77 72 76 88 Z" fill="' + cl + '" opacity=".9"/>' +
      '<path d="M100 52 C100 68 100 84 100 96" fill="none" stroke="' + cd + '" stroke-width="1.6" opacity=".7"/>' +
      '<path d="M61 96 C80 90 120 90 139 96 L139 100 L61 100 Z" fill="' + cd + '"/>' +
      '<path d="M56 100 C76 91 124 91 144 100 C145 107 140 110 135 107 C114 100 86 100 65 107 C60 110 55 107 56 100 Z" fill="' + cd + '"' + OUT + '/>' +
      '<path d="M64 101 C84 95 116 95 136 101" fill="none" stroke="' + cl + '" stroke-width="2" stroke-linecap="round" opacity=".7"/>' +
      '<circle cx="100" cy="51" r="4.5" fill="' + c + '"' + OUT + '/><circle cx="98.6" cy="49.6" r="1.4" fill="' + cl + '"/>' +
      // 종 무늬 + 빨간 리본 + 반짝

      '<path d="M100 62 c-8 0 -10 7 -10 13 c0 4 -2 6 -5 8 h30 c-3 -2 -5 -4 -5 -8 c0 -6 -2 -13 -10 -13 z" fill="#ffe27a" stroke="#8a5a00" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M94 68 c-1.5 3 -1.5 6 -1.2 9" fill="none" stroke="#fff8d8" stroke-width="2" stroke-linecap="round"/><circle cx="100" cy="86.5" r="3" fill="#8a5a00"/>' +
      // 종 위의 작은 빨간 리본
      '<path d="M100 62 l-7 -4 v8 z M100 62 l7 -4 v8 z" fill="' + RED + '" stroke="' + INK + '" stroke-width="1.6" stroke-linejoin="round"/><circle cx="100" cy="62" r="2.2" fill="' + RED_SH + '" stroke="' + INK + '" stroke-width="1.2"/>' +
      '<path d="M127 62 l1.6 4 l4 1.6 l-4 1.6 l-1.6 4 l-1.6 -4 l-4 -1.6 l4 -1.6 z" fill="#fff" opacity=".9"/>';
    return s;
  }

  /* ── 보드판과 글씨 ── */
  var MARKS = '①②③④';
  function boardText(b, cx, cy, w, h) {
    if (!b || b.kind === 'blank' || b.text == null || b.text === '') return '';
    var t = String(b.text), fs, col = '#1f2233', ff = "Jua, 'Pretendard', sans-serif";
    if (b.kind === 'ox') { col = /^o$/i.test(t) ? '#1e88e5' : '#e53950'; t = t.toUpperCase(); return '<text x="' + cx + '" y="' + (cy + h * 0.30) + '" text-anchor="middle" font-family="' + ff + '" font-size="' + (h * 0.9) + '" font-weight="900" fill="' + col + '">' + e(t) + '</text>'; }
    if (b.kind === 'mc') return '<text x="' + cx + '" y="' + (cy + h * 0.27) + '" text-anchor="middle" font-family="' + ff + '" font-size="' + (h * 0.78) + '" fill="#1f2233">' + e(MARKS[+t - 1] || t) + '</text>';
    if (b.kind === 'mark') { col = b.color || '#1f8f55'; return '<text x="' + cx + '" y="' + (cy + h * 0.24) + '" text-anchor="middle" font-family="' + ff + '" font-size="' + (h * 0.62) + '" fill="' + col + '">' + e(t) + '</text>'; }
    // 글자: 길이에 맞춰 크기를 줄이고, 길면 두 줄 (최대 14자)
    var chars = Array.from(t);
    if (chars.length > 14) chars = chars.slice(0, 13).concat(['…']);
    var lines = [chars.join('')];
    if (chars.length > 6) {
      var mid = Math.ceil(chars.length / 2), sp = chars.join('').lastIndexOf(' ', mid + 1);
      var cut = sp > 1 && Math.abs(sp - mid) <= 3 ? sp : mid;
      lines = [chars.slice(0, cut).join('').trim(), chars.slice(cut).join('').trim()];
    }
    var longest = Math.max.apply(null, lines.map(function (l) { return Array.from(l).length; }));
    fs = Math.min(h * (lines.length > 1 ? 0.40 : 0.62), (w * 0.82) / Math.max(1, longest) * 1.05);
    return lines.map(function (l, i) {
      var y = cy + fs * 0.36 + (lines.length > 1 ? (i - 0.5) * fs * 1.05 : 0);
      return '<text x="' + cx + '" y="' + y.toFixed(1) + '" text-anchor="middle" font-family="' + ff + '" font-size="' + fs.toFixed(1) + '" fill="' + col + '">' + e(l) + '</text>';
    }).join('');
  }
  function board(b, x, y, w, h, tilt) {
    var st = b && b.state, edge = st === 'ok' ? '#2fd47c' : st === 'no' ? '#ff5a6a' : '#f59a2e', dark = st === 'ok' ? '#1ea862' : st === 'no' ? '#d83c50' : '#cf7412';
    var cx = x + w / 2, cy = y + h / 2;
    return '<g' + (tilt ? ' transform="rotate(' + tilt + ' ' + cx + ' ' + cy + ')"' : '') + '>' +
      '<rect x="' + (x + 2) + '" y="' + (y + 4) + '" width="' + w + '" height="' + h + '" rx="11" fill="#000" opacity=".16"/>' +
      '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="11" fill="' + edge + '"' + OUT + '/>' +
      '<path d="M' + (x + 6) + ' ' + (y + h - 4.5) + ' h' + (w - 12) + '" stroke="' + dark + '" stroke-width="5" stroke-linecap="round"/>' +
      '<rect x="' + (x + 6) + '" y="' + (y + 6) + '" width="' + (w - 12) + '" height="' + (h - 13) + '" rx="6" fill="#fffef8" stroke="' + INK + '" stroke-width="1.4" opacity=".98"/>' +
      '<path d="M' + (x + 12) + ' ' + (y + 12) + ' h' + (w * 0.22) + '" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".9"/>' +
      boardText(b, cx, cy - 0.5, w - 12, h - 13) + '</g>';
  }
  /** 보드판을 잡은 손: 손등 + 손가락 세 개가 판 위로 넘어온 모습. side = 1 왼손(판의 왼쪽 가장자리), -1 오른손 */
  function hand(x, y, side) {
    side = side || 1;
    var f = function (dy) { return '<rect x="' + (side > 0 ? x + 2 : x - 13) + '" y="' + (y + dy) + '" width="11" height="6.4" rx="3.2" fill="' + SKIN + '" stroke="' + INK + '" stroke-width="2"/>'; };
    return '<circle cx="' + x + '" cy="' + y + '" r="10.5" fill="' + SKIN + '"' + OUT + '/><path d="M' + (x - side * 6) + ' ' + (y + 6) + ' q' + (side * 5) + ' 4 ' + (side * 10) + ' 1" fill="none" stroke="' + SKIN_SH + '" stroke-width="2.4" stroke-linecap="round"/>' +
      f(-8.5) + f(-3) + f(2.5);
  }
  function sleeve(d, cuff) {
    return '<path d="' + d + '" fill="' + NAVY + '"' + OUT + '/>' + (cuff ? '<path d="' + cuff + '" fill="none" stroke="#e8eefc" stroke-width="5" stroke-linecap="round"/>' : '');
  }

  /** 캐릭터 한 명 (viewBox 200×270) */
  function svg(o) {
    o = o || {};
    var g = o.g === 'f' ? 'f' : 'm', pose = o.pose || 'show', face = o.face || (pose === 'cheer' ? 'happy' : pose === 'out' ? 'sad' : 'smile');
    var s = '<svg class="av" viewBox="0 0 200 270" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">';
    s += pose === 'out' ? '<g filter="url(#avGray)" opacity=".75">' : '<g>';
    s += legs() + hairBack(g) + torso(g);
    if (pose === 'cheer') {
      // 두 팔을 번쩍 들고 보드판을 머리 위로
      s += sleeve('M64 168 C54 150 44 126 42 96 L58 92 C62 120 70 142 80 160 Z', 'M44 100 L57 97') + sleeve('M136 168 C146 150 156 126 158 96 L142 92 C138 120 130 142 120 160 Z', 'M156 100 L143 97');
      s += head(g, face, o.cap);
      s += board(o.board, 26, 2, 148, 58, -4) + hand(44, 64, 1) + hand(156, 60, -1);
    } else {
      // 보드판을 가슴 앞에 (탈락이면 조금 내려서 기울임)
      var dy = pose === 'out' ? 22 : 0, tilt = pose === 'out' ? -6 : 0;
      s += sleeve('M60 168 C50 176 42 184 38 ' + (188 + dy) + ' L52 ' + (194 + dy) + ' C56 186 62 180 70 176 Z', 'M41 ' + (186 + dy) + ' L52 ' + (191 + dy)) + sleeve('M140 168 C150 176 158 184 162 ' + (188 + dy) + ' L148 ' + (194 + dy) + ' C144 186 138 180 130 176 Z', 'M159 ' + (186 + dy) + ' L148 ' + (191 + dy));
      s += head(g, face, o.cap);
      s += board(o.board, 30, 158 + dy, 140, 64, tilt) + hand(31, 192 + dy, 1) + hand(169, 192 + dy, -1);
    }
    s += '</g><defs><filter id="avGray"><feColorMatrix type="saturate" values="0.05"/></filter></defs></svg>';
    return s;
  }

  /** 학생 답 → 보드판 내용 */
  function answerBoard(type, a, state) {
    if (!a) return { kind: 'mark', text: '…', color: '#9aa3b8', state: state };
    if (type === 'OX') return { kind: 'ox', text: a, state: state };
    if (type === '객관식') return { kind: 'mc', text: a, state: state };
    return { kind: 'text', text: a, state: state };
  }
  return { svg: svg, answerBoard: answerBoard };
})();
