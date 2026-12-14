/**
 * 도전! 골든벨 — 문제은행 도구 (진행 화면만 쓴다)
 *
 * 문제는 두 곳에서 온다
 *   1) data/questions.js   : 저장소에 들어 있는 기본 문제 (원래 [문제은행] 시트 열 그대로 + 그림)
 *   2) Firebase bank/custom: 진행 화면 [문제은행]에서 엑셀로 올리거나 한 문제씩 넣은 문제
 *      → 기본 문제와 ID가 같으면 custom이 기본 문제를 덮어쓴다 (고치기·숨기기)
 *   + Firebase bank/alts   : 정답 공개 화면에서 [정답 인정]하며 '다음부터도 인정'한 답
 *
 * 학생 화면은 이 파일과 문제은행을 불러오지 않는다. 학생에게는 진행 화면이 '정답을 뺀 문제'만 보낸다.
 */
'use strict';
var BANK_COLS = ['ID', '소단원', '차시', '배움주제', '난이도', '유형', '문제', '보기1', '보기2', '보기3', '보기4', '정답', '인정답안', '해설', '쪽', '사용', '과목', '분류', '그림'];
var SUBNAME = {
  '1-1': '선사 시대와 고조선', '1-2': '고대 사람들의 생각과 생활', '1-3': '고려 사회와 사람들의 생활',
  '2-1': '유교 문화와 조선 사회', '2-2': '조선 후기 사회 변화', '3-1': '식민 통치와 저항', '3-2': '8·15 광복과 6·25 전쟁'
};
var MARKS = '①②③④';

var Bank = (function () {
  var list = [], byId = {}, fileIds = {}, gone = [];   // gone: 선생님이 지운 기본 문제(되살리기용)

  /** 시트 한 줄(배열) → 문제 객체 */
  function fromRow(r) {
    var g = function (i) { return r[i] == null ? '' : String(r[i]).trim(); };
    return {
      id: g(0), sub: g(1), les: g(2), topic: g(3), diff: g(4), type: g(5), q: g(6),
      ch: [g(7), g(8), g(9), g(10)], a: g(11), alts: splitAlts(g(12)), exp: g(13), page: g(14),
      use: g(15).toUpperCase() !== 'N', subj: g(16) || '사회', cat: g(17), img: safeImg(g(18))
    };
  }
  /** 그림 주소는 http(s)만 받는다 */
  function safeImg(u) { u = String(u || '').trim(); return /^https?:\/\/\S+$/i.test(u) ? u : ''; }
  function splitAlts(s) { return String(s || '').split(/[,，]/).map(function (x) { return x.trim(); }).filter(Boolean); }
  function valid(q) {
    return q.id && q.sub && q.les && q.q && q.a && ['하', '중', '상'].indexOf(q.diff) >= 0 && ['단답', 'OX', '객관식'].indexOf(q.type) >= 0;
  }

  /** Firebase custom 한 개 → 문제 객체 */
  function fromCustom(c, k) {
    return { id: c.id || k, sub: c.sub, les: c.les, topic: c.topic || '', diff: c.diff, type: c.type, q: c.q,
      ch: arr(c.ch).concat(['', '', '', '']).slice(0, 4), a: String(c.a == null ? '' : c.a), alts: splitAlts(c.alts), exp: c.exp || '', page: c.page || '',
      use: c.use !== false, subj: c.subj || '사회', cat: c.cat || '', img: safeImg(c.img), src: 'custom', key: k };
  }
  /** 기본 문제 + Firebase 문제를 합친다. custom과 alts는 Firebase에서 읽은 값 */
  function load(custom, extraAlts) {
    list = []; byId = {}; fileIds = {}; gone = [];
    var bad = 0, cus = {};
    Object.keys(custom || {}).forEach(function (k) { if (custom[k]) cus[custom[k].id || k] = k; });
    (window.QBANK || []).forEach(function (r) {
      var q = fromRow(r);
      if (!q.id && !q.q) return;               // 빈 줄
      if (!valid(q)) { bad++; return; }
      q.src = 'file'; fileIds[q.id] = 1;
      if (cus[q.id]) {                         // 선생님이 고친(또는 숨긴·지운) 문제가 있으면 그쪽을 쓴다
        var cc = custom[cus[q.id]];
        if (cc && cc.del) { q.key = cus[q.id]; gone.push(q); }   // 지운 기본 문제: 출제·목록에서 빼고 '되살리기'만 남긴다
        return;
      }
      add(q);
    });
    Object.keys(custom || {}).forEach(function (k) {
      var c = custom[k]; if (!c) return;
      if (c.del) return;                       // 지움 표시(기본 문제를 지운 것)는 문제가 아니다
      var q = fromCustom(c, k);
      q.over = !!fileIds[q.id];
      if (valid(q)) add(q); else bad++;
    });
    Object.keys(extraAlts || {}).forEach(function (id) {
      var q = byId[id]; if (!q) return;
      splitAlts(extraAlts[id]).forEach(function (a) { if (q.alts.indexOf(a) < 0) q.alts.push(a); });
    });
    if (bad) console.warn('[Bank] 형식이 맞지 않아 빠진 문제', bad, '개');
    return { total: list.length, bad: bad };
  }
  function add(q) { if (byId[q.id]) { console.warn('[Bank] ID 중복, 뒤엣것 무시:', q.id); return; } byId[q.id] = q; list.push(q); }

  /** 정답 비교용으로 다듬기: 띄어쓰기·문장부호·괄호 빼고 소문자 */
  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/[\s·.,!?'"“”‘’『』「」《》〈〉()\[\]{}<>~\-_/]/g, ''); }
  function isRight(q, ans) {
    var a = String(ans == null ? '' : ans).trim();
    if (!a) return false;
    if (q.type === 'OX') return a.toUpperCase() === q.a.toUpperCase();
    if (q.type === '객관식') return a === String(q.a).replace(/[^1-4]/g, '');
    var n = norm(a);
    return [q.a].concat(q.alts).some(function (x) { return norm(x) && norm(x) === n; });
  }
  /** 화면에 보일 정답 (객관식은 '③ 보기내용') */
  function answerText(q) {
    if (q.type === '객관식') { var i = +String(q.a).replace(/[^1-4]/g, '') - 1; return MARKS[i] + ' ' + (q.ch[i] || ''); }
    return q.a;
  }
  /** 학생에게 보내는 문제 (정답·해설 없음) */
  function pub(q, no, total, sec) {
    return { id: q.id, no: no, total: total, sec: sec, diff: q.diff, type: q.type, q: q.q,
      ch: q.type === '객관식' ? q.ch : [], subj: q.subj, cat: q.cat, sub: q.sub, les: q.les, page: q.page, img: q.img || '' };
  }

  function lessonKey(q) { return q.subj + '|' + q.cat + '|' + q.sub + '|' + q.les; }

  /** 범위 고르기 화면용 나무: 과목·분류 → 소단원 → 차시 (남은 문제 수 포함) */
  function tree(used) {
    used = used || {};
    var groups = {}, order = [];
    list.forEach(function (q) {
      if (!q.use) return;
      var gk = q.subj + '|' + q.cat;
      if (!groups[gk]) { groups[gk] = { gkey: gk, subj: q.subj, cat: q.cat, subs: {}, so: [] }; order.push(gk); }
      var g = groups[gk];
      if (!g.subs[q.sub]) { g.subs[q.sub] = { skey: gk + '|' + q.sub, sub: q.sub, lessons: {}, lo: [] }; g.so.push(q.sub); }
      var s = g.subs[q.sub];
      if (!s.lessons[q.les]) { s.lessons[q.les] = { key: lessonKey(q), les: q.les, all: { 하: 0, 중: 0, 상: 0 }, avail: { 하: 0, 중: 0, 상: 0 } }; s.lo.push(q.les); }
      var l = s.lessons[q.les];
      l.all[q.diff]++;
      if (!used[q.id]) l.avail[q.diff]++;
    });
    var cmp = function (a, b) { return a.localeCompare(b, 'ko', { numeric: true }); };
    return order.map(function (gk) {
      var g = groups[gk];
      return { gkey: g.gkey, subj: g.subj, cat: g.cat, subs: g.so.sort(cmp).map(function (sk) {
        var s = g.subs[sk];
        return { skey: s.skey, sub: s.sub, lessons: s.lo.sort(cmp).map(function (lk) { return s.lessons[lk]; }) };
      }) };
    });
  }

  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  /** 여러 줄(배열)에서 하나씩 돌아가며 뽑는다. 한 줄이 바닥나면 남은 줄끼리 계속 → 고르게 + 모자라면 서로 채움 */
  function roundRobin(lines, n) {
    lines = shuffle(lines.filter(function (l) { return l.length; }).map(function (l) { return l.slice(); }));
    var out = [];
    while (out.length < n && lines.length) {
      for (var i = 0; i < lines.length && out.length < n; i++) out.push(lines[i].shift());
      lines = lines.filter(function (l) { return l.length; });
    }
    return out;
  }
  /** 한 과목의 문제들을 단원·차시별로 섞어 한 줄로 (같은 차시만 몰리지 않게) */
  function spreadLessons(qs) {
    var by = {};
    qs.forEach(function (q) { var k = q.sub + '|' + q.les; (by[k] = by[k] || []).push(q); });
    var lines = Object.keys(by).map(function (k) { return shuffle(by[k]); });
    return roundRobin(lines, qs.length);
  }

  /**
   * 출제할 문제 고르기
   * opt: {lessons:[key], counts:{하,중,상}, order:'diff'|'random', fillUsed:bool, mix:'even'|'pool'}
   *   mix 'even'(기본): 난이도마다 고른 과목에 똑같이 나누고, 과목 안에서는 단원·차시를 돌아가며 뽑는다.
   *                     어떤 과목에 그 난이도 문제가 모자라면 다른 과목이 대신 채운다.
   *   mix 'pool'      : 고른 범위 전체에서 그냥 무작위 (문제가 많은 과목이 더 많이 나온다)
   *   order 'diff'    : 하→중→상. 같은 난이도 안에서는 과목이 번갈아 나온다.
   * 돌려줌: {ids:[...], notes:[모자란 안내], bySubj:{과목:문제 수}}
   */
  function pick(opt, used) {
    used = used || {};
    var sel = {}; (opt.lessons || []).forEach(function (k) { sel[k] = 1; });
    var even = opt.mix !== 'pool';
    var notes = [], chosen = [], short = {}, selSubj = {};
    list.forEach(function (q) { if (q.use && sel[lessonKey(q)]) selSubj[q.subj] = 1; });
    ['하', '중', '상'].forEach(function (d) {
      var want = +(opt.counts && opt.counts[d]) || 0; if (!want) return;
      var pool = list.filter(function (q) { return q.use && q.diff === d && sel[lessonKey(q)]; });
      var take = function (qs, n) {
        if (!even) return shuffle(qs.slice()).slice(0, n);
        var bySubj = {};
        qs.forEach(function (q) { (bySubj[q.subj] = bySubj[q.subj] || []).push(q); });
        return roundRobin(Object.keys(bySubj).map(function (k) { return spreadLessons(bySubj[k]); }), n);
      };
      var got = take(pool.filter(function (q) { return !used[q.id]; }), want);
      if (even) {   // 과목마다 공평한 몫보다 적게 나온 과목 기록 → 안내 문구
        var cnt = {};
        got.forEach(function (q) { cnt[q.subj] = (cnt[q.subj] || 0) + 1; });
        var ks = Object.keys(selSubj), fair = Math.floor(got.length / Math.max(1, ks.length));
        if (ks.length > 1) ks.forEach(function (k) { if ((cnt[k] || 0) < fair) (short[k] = short[k] || []).push(d); });
      }
      if (got.length < want && opt.fillUsed) got = got.concat(take(pool.filter(function (q) { return used[q.id]; }), want - got.length));
      if (got.length < want) notes.push('난이도 ' + d + ' 문제가 ' + want + '개 중 ' + got.length + '개만 있어서 그만큼만 내요.');
      chosen = chosen.concat(got);
    });
    if (opt.order === 'random') shuffle(chosen);
    var bySubj = {}; chosen.forEach(function (q) { bySubj[q.subj] = (bySubj[q.subj] || 0) + 1; });
    Object.keys(short).forEach(function (k) { if (bySubj[k]) notes.push(k + ' 과목은 ' + short[k].join('·') + ' 문제가 모자라서 다른 과목이 대신 채웠어요.'); });
    if (even && Object.keys(bySubj).length > 1) {
      var missing = Object.keys(selSubj).filter(function (k) { return !bySubj[k]; });
      if (missing.length) notes.push(missing.join(', ') + ' 과목은 남은 문제가 없어서 빠졌어요.');
    }
    return { ids: chosen.map(function (q) { return q.id; }), notes: notes, bySubj: bySubj };
  }

  /**
   * 새로 추가할 문제의 ID (기존 것과 안 겹치게)
   *   사회·역사퀴즈(원래 문제)는 '소단원-번호', 다른 과목은 '과목-단원-번호' (예: 수학-2-001)
   *   taken: 이번에 함께 올리는 중이라 아직 문제은행에 없는 ID들
   */
  function nextId(sub, subj, taken) {
    var prefix = (!subj || subj === '사회' ? '' : subj + '-') + sub;
    prefix = prefix.replace(/[.#$\[\]\/\s]+/g, '_');
    var max = 0, re = new RegExp('^' + prefix.replace(/[-\\^$*+?.()|{}]/g, '\\$&') + '-(\\d+)$');
    var scan = function (id) { var m = String(id).match(re); if (m) max = Math.max(max, +m[1]); };
    list.forEach(function (q) { scan(q.id); });
    Object.keys(fileIds).forEach(scan);
    Object.keys(taken || {}).forEach(scan);
    return prefix + '-' + String(max + 1).padStart(3, '0');
  }
  function isFileId(id) { return !!fileIds[id]; }
  function fileRow(id) { var r = (window.QBANK || []).find(function (x) { return x[0] === id; }); return r ? fromRow(r) : null; }

  return {
    load: load, get: function (id) { return byId[id] || null; }, all: function () { return list; }, gone: function () { return gone; },
    norm: norm, isRight: isRight, answerText: answerText, pub: pub, tree: tree, pick: pick, nextId: nextId,
    lessonKey: lessonKey, splitAlts: splitAlts, safeImg: safeImg, valid: valid, isFileId: isFileId, fileRow: fileRow
  };
})();
