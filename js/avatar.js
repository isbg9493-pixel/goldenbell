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
  var INK = '#1f2233', SKIN = '#ffe1cc', NAVY = '#26386e', NAVY2 = '#1d2c58', PANTS = '#2e3a56', SHIRT = '#cfe6ff', RED = '#c8323f', HAIR = '#4a2f22';

  function shade(hex, k) {   // 모자 챙 색: 모자 색을 조금 어둡게
    var n = parseInt(String(hex).replace('#', ''), 16); if (isNaN(n)) return '#c9302c';
    var r = Math.round(((n >> 16) & 255) * k), g = Math.round(((n >> 8) & 255) * k), b = Math.round((n & 255) * k);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }
  function e(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* ── 부분 그림 ── */
  function legs() {
    return '<path d="M100 226 C80 222 46 226 34 240 C30 252 44 260 62 258 C78 256 92 250 100 246 Z" fill="' + PANTS + '" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/>' +
      '<path d="M100 226 C120 222 154 226 166 240 C170 252 156 260 138 258 C122 256 108 250 100 246 Z" fill="' + PANTS + '" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/>' +
      '<ellipse cx="76" cy="254" rx="16" ry="9" fill="#f4f6fb" stroke="' + INK + '" stroke-width="3"/><path d="M62 257 h28" stroke="#9aa3b8" stroke-width="3"/>' +
      '<ellipse cx="124" cy="254" rx="16" ry="9" fill="#f4f6fb" stroke="' + INK + '" stroke-width="3"/><path d="M110 257 h28" stroke="#9aa3b8" stroke-width="3"/>';
  }
  function torso(g) {
    var s = '<path d="M58 168 C62 158 80 154 100 154 C120 154 138 158 142 168 L148 228 C130 236 70 236 52 228 Z" fill="' + NAVY + '" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/>' +
      '<path d="M86 155 L100 186 L114 155 Z" fill="' + SHIRT + '" stroke="' + INK + '" stroke-width="2.5" stroke-linejoin="round"/>' +
      '<path d="M86 155 L94 176 L100 186 M114 155 L106 176 L100 186" fill="none" stroke="' + NAVY2 + '" stroke-width="2"/>';
    if (g === 'f') s += '<path d="M100 164 L88 157 L88 171 Z M100 164 L112 157 L112 171 Z" fill="' + RED + '" stroke="' + INK + '" stroke-width="2" stroke-linejoin="round"/><circle cx="100" cy="164" r="3.5" fill="' + RED + '" stroke="' + INK + '" stroke-width="2"/>';
    else s += '<path d="M97 158 h6 l2 6 l-4 22 h-2 l-4 -22 z" fill="' + RED + '" stroke="' + INK + '" stroke-width="2" stroke-linejoin="round"/>';
    return s;
  }
  function hairBack(g) {   // 얼굴 뒤에 깔리는 머리 (여학생: 양 갈래)
    if (g !== 'f') return '';
    return '<path d="M60 104 C52 122 50 140 56 156 C60 162 68 160 70 152 C66 138 66 122 70 108 Z" fill="' + HAIR + '" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/>' +
      '<path d="M140 104 C148 122 150 140 144 156 C140 162 132 160 130 152 C134 138 134 122 130 108 Z" fill="' + HAIR + '" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/>' +
      '<circle cx="62" cy="138" r="4.5" fill="' + RED + '" stroke="' + INK + '" stroke-width="2"/><circle cx="138" cy="138" r="4.5" fill="' + RED + '" stroke="' + INK + '" stroke-width="2"/>';
  }
  function head(g, face, cap) {
    var s = '<rect x="92" y="140" width="16" height="16" fill="' + SKIN + '" stroke="' + INK + '" stroke-width="3"/>' +
      '<circle cx="61" cy="114" r="9" fill="' + SKIN + '" stroke="' + INK + '" stroke-width="3"/><circle cx="139" cy="114" r="9" fill="' + SKIN + '" stroke="' + INK + '" stroke-width="3"/>' +
      '<ellipse cx="100" cy="112" rx="38" ry="36" fill="' + SKIN + '" stroke="' + INK + '" stroke-width="3"/>';
    // 모자 아래로 보이는 머리카락
    s += g === 'f'
      ? '<path d="M64 98 C66 112 72 118 78 112 C82 120 92 116 96 106 C102 116 116 120 124 110 C128 118 134 112 136 98 Z" fill="' + HAIR + '" stroke="' + INK + '" stroke-width="2.5" stroke-linejoin="round"/>'
      : '<path d="M64 98 C66 108 70 112 74 106 C78 112 86 112 90 104 C96 110 106 110 112 102 C118 110 128 108 136 98 Z" fill="' + HAIR + '" stroke="' + INK + '" stroke-width="2.5" stroke-linejoin="round"/>';
    // 볼·눈·입
    s += '<ellipse cx="78" cy="128" rx="7" ry="4.5" fill="#ffb3b3" opacity=".9"/><ellipse cx="122" cy="128" rx="7" ry="4.5" fill="#ffb3b3" opacity=".9"/>';
    if (face === 'sad') s += '<path d="M80 116 q6 -4 12 0 M108 116 q6 -4 12 0" stroke="' + INK + '" stroke-width="3" fill="none" stroke-linecap="round"/>' +
      '<path d="M90 136 q10 -8 20 0" stroke="' + INK + '" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M124 118 q3 6 0 9 q-3 -3 0 -9" fill="#7fc6ff"/>';
    else if (face === 'think') s += '<circle cx="86" cy="116" r="3.6" fill="' + INK + '"/><circle cx="114" cy="116" r="3.6" fill="' + INK + '"/><path d="M93 134 h14" stroke="' + INK + '" stroke-width="3" stroke-linecap="round"/>';
    else if (face === 'happy') s += '<path d="M80 117 q6 -7 12 0 M108 117 q6 -7 12 0" stroke="' + INK + '" stroke-width="3" fill="none" stroke-linecap="round"/>' +
      '<path d="M86 128 q14 18 28 0 z" fill="#d9434f" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/><path d="M92 134 q8 5 16 0" fill="#ff8fa0"/>';
    else s += '<circle cx="86" cy="116" r="3.6" fill="' + INK + '"/><circle cx="114" cy="116" r="3.6" fill="' + INK + '"/>' +
      '<path d="M88 128 q12 12 24 0 z" fill="#fff" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/>';
    // 모자 (골든벨 모자)
    var c = cap || '#ffd23f';
    s += '<path d="M62 100 C60 70 78 54 100 54 C122 54 140 70 138 100 Z" fill="' + c + '" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/>' +
      '<path d="M58 100 C76 92 124 92 142 100 C142 106 138 108 134 106 C114 100 86 100 66 106 C62 108 58 106 58 100 Z" fill="' + shade(c, 0.72) + '" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/>' +
      '<circle cx="100" cy="53" r="4" fill="' + c + '" stroke="' + INK + '" stroke-width="2.5"/>' +
      // 종 무늬 + 리본
      '<path d="M86 74 l8 3 M114 74 l-8 3" stroke="' + RED + '" stroke-width="4" stroke-linecap="round"/>' +
      '<path d="M100 64 c-7 0 -9 6 -9 12 c0 4 -2 6 -4 8 h26 c-2 -2 -4 -4 -4 -8 c0 -6 -2 -12 -9 -12 z" fill="#ffcf3a" stroke="#8a5a00" stroke-width="2"/><circle cx="100" cy="86" r="2.5" fill="#8a5a00"/>';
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
    var st = b && b.state, edge = st === 'ok' ? '#2fd47c' : st === 'no' ? '#ff5a6a' : '#f08c2c';
    var cx = x + w / 2, cy = y + h / 2;
    return '<g' + (tilt ? ' transform="rotate(' + tilt + ' ' + cx + ' ' + cy + ')"' : '') + '>' +
      '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="9" fill="#fff" stroke="' + edge + '" stroke-width="7"/>' +
      '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="9" fill="none" stroke="' + INK + '" stroke-width="2" opacity=".55"/>' +
      boardText(b, cx, cy, w, h) + '</g>';
  }
  function hand(x, y) { return '<circle cx="' + x + '" cy="' + y + '" r="11" fill="' + SKIN + '" stroke="' + INK + '" stroke-width="3"/>'; }
  function sleeve(d) { return '<path d="' + d + '" fill="' + NAVY + '" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>'; }

  /** 캐릭터 한 명 (viewBox 200×270) */
  function svg(o) {
    o = o || {};
    var g = o.g === 'f' ? 'f' : 'm', pose = o.pose || 'show', face = o.face || (pose === 'cheer' ? 'happy' : pose === 'out' ? 'sad' : 'smile');
    var s = '<svg class="av" viewBox="0 0 200 270" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">';
    s += pose === 'out' ? '<g filter="url(#avGray)" opacity=".75">' : '<g>';
    s += legs() + hairBack(g) + torso(g);
    if (pose === 'cheer') {
      // 두 팔을 번쩍 들고 보드판을 머리 위로
      s += sleeve('M64 168 C54 150 44 126 42 96 L58 92 C62 120 70 142 80 160 Z') + sleeve('M136 168 C146 150 156 126 158 96 L142 92 C138 120 130 142 120 160 Z');
      s += head(g, face, o.cap);
      s += board(o.board, 26, 0, 148, 58, -4) + hand(46, 62) + hand(154, 58);
    } else {
      // 보드판을 가슴 앞에 (탈락이면 조금 내려서 기울임)
      var dy = pose === 'out' ? 22 : 0, tilt = pose === 'out' ? -6 : 0;
      s += sleeve('M60 168 C50 176 42 184 38 ' + (188 + dy) + ' L52 ' + (194 + dy) + ' C56 186 62 180 70 176 Z') + sleeve('M140 168 C150 176 158 184 162 ' + (188 + dy) + ' L148 ' + (194 + dy) + ' C144 186 138 180 130 176 Z');
      s += head(g, face, o.cap);
      s += board(o.board, 30, 158 + dy, 140, 64, tilt) + hand(34, 192 + dy) + hand(166, 192 + dy);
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
