/**
 * 💰 MKL 학급 은행 연결 (MKL WORLD 허브 = 우리반 체크보드) — 진행 화면 전용 (wonri-engine PLAN §5, M6)
 *
 * 흐름
 *  1) 대기실 [💰 학급 명단 입장 켜기] → 체크보드에 '두 번째 앱'으로 붙어 명단을 rooms/{방}/cls 에 복사
 *     (체크보드 교사 비밀번호를 이 기기에서 한 번 넣으면 다음부터는 묻지 않음 — 체크보드 hosts/{uid})
 *  2) 학생은 이름을 쓰는 대신 명단에서 자기 이름을 누른다 → rooms/{방}/claim/{체크보드번호} = 내 uid (한 이름에 한 기기)
 *  3) 게임이 끝나면 [💰 MKL 주기] → 계산표(참가·정답·순위)를 선생님이 확인·고침 → 체크보드 장부(app 'goldenbell')에 적립
 *     같은 게임은 한 번만(ref goldenbell:{방}:{게임번호}), 하루 상한은 체크보드 앱 상한(기본 5)
 * 학생 기기는 체크보드에 붙지 않는다(비밀번호를 묻지 않음). 정답·점수 같은 계산은 진행 기기가 한다.
 */
'use strict';
var MKL_HUB_DEFAULT = window.MKL_HUB || 'AIzaSyD5dz7lP6ms7ugJcKFAJkzSB1kgjJUqdpM.classcheck-a6747.asia-southeast1';   // config.js 의 window.MKL_HUB
// 보상 규칙 (한 게임, 한 사람) — 합계는 체크보드 '골든벨' 한 번 최대(max)·하루 상한(cap)을 넘지 않는다
var MKL_RULE = { join: 1, okPer: 3, okMax: 2, win: 2, second: 1 };
var MKL = { lib: null, hub: null, code: '', teacher: false };

function mklEngineUrls() { return [new URL('../wonri-engine/v1/', location.href).href, 'https://isbg9493-pixel.github.io/wonri-engine/v1/']; }
async function mklLib() {
  if (MKL.lib) return MKL.lib;
  var last;
  for (var u of mklEngineUrls()) { try { MKL.lib = await import(u + 'bank-client.js'); return MKL.lib; } catch (e) { last = e; } }
  throw last || new Error('ENGINE');
}
/** 체크보드에 교사로 붙기. 필요하면 연결 코드·교사 비밀번호를 묻는다 → true/false */
async function mklConnect() {
  if (MKL.hub && MKL.teacher) return true;
  var code = store('gb_mkl_code') || MKL_HUB_DEFAULT;
  try {
    var lib = await mklLib();
    if (!lib.configFromCode(code)) { code = (await AK.prompt('우리반 체크보드 연결 코드(apiKey.projectId.region)를 넣어 주세요', '') || '').trim(); if (!lib.configFromCode(code)) return false; }
    MKL.hub = await lib.connectHub(code, { name: 'mkl-hub-gb' });
    MKL.teacher = await MKL.hub.isTeacher();
    if (!MKL.teacher) {
      var pw = await AK.prompt('우리반 체크보드 [교사 비밀번호]를 넣어 주세요.\n(이 기기에서 한 번만 물어요)', { password: true });
      if (!pw) return false;
      MKL.teacher = await MKL.hub.teacherLogin(pw);
      if (!MKL.teacher) { toast('체크보드 교사 비밀번호가 달라요.'); return false; }
    }
    store('gb_mkl_code', code); MKL.code = code;
    return true;
  } catch (e) {
    console.warn('[mkl]', e);
    toast('체크보드에 연결하지 못했어요. 인터넷과 wonri-engine 저장소(Pages)를 확인해 주세요.');
    return false;
  }
}

/* ── 대기실 패널 ── */
function renderMklPanel() {
  var box = $('mklPanel'); if (!box || !V) return;
  var cls = (R && R.cls) || null, n = cls ? Object.keys(cls).length : 0;
  if (!cls) {
    box.innerHTML = '<div class="mklbox"><button class="btn ghost" onclick="mklOn()">💰 학급 명단으로 입장 켜기 (MKL)</button>' +
      '<div class="muted" style="font-size:13px">켜면 학생이 우리반 체크보드 명단에서 자기 이름을 눌러 들어오고, 끝나면 MKL을 줄 수 있어요.</div></div>';
    return;
  }
  var ps = players(), linked = ps.filter(function (p) { return p.hs; }).length;
  box.innerHTML = '<div class="mklbox on">💰 <b>학급 명단 입장</b> · 명단 ' + n + '명 · 연결된 참가자 ' + linked + '/' + ps.length + '명' +
    (ps.length > linked ? '<div class="muted" style="font-size:13px">이름을 직접 쓰고 들어온 친구는 학생 화면에서 자기 이름을 한 번 눌러 주면 돼요.</div>' : '') +
    ' <button class="btn ghost" style="padding:4px 10px;font-size:13px" onclick="mklOff()">끄기</button></div>';
}
async function mklOn() {
  if (!(await mklConnect())) return;
  var list = await MKL.hub.roster(), cls = {};
  list.forEach(function (x) { cls[x.sid] = { no: x.no, n: String(x.name).slice(0, 12) }; });
  if (!list.length) { toast('체크보드 명단이 비어 있어요.'); return; }
  await FB.update(rp(), { cls: cls, claim: null });
  toast('학급 명단 ' + list.length + '명을 불러왔어요. 학생 화면에 이름 단추가 나와요.');
}
async function mklOff() {
  if (!await AK.confirm('학급 명단 입장을 끌까요? (MKL은 줄 수 없게 돼요)')) return;
  await FB.update(rp(), { cls: null, claim: null });
}

/* ── 게임 끝: 보상 계산·보내기 ── */
function mklPlan() {
  var ps = players().filter(function (p) { return p.hs && p.out !== -1; });
  var survival = V.cfg && V.cfg.mode === 'survival', bonus = {};
  if (V.teamMode && V.standings.length) {
    var avgs = V.standings.map(function (t) { return t.avg; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
    V.standings.forEach(function (t) { var r = avgs.indexOf(t.avg); bonus[t.id] = r === 0 ? MKL_RULE.win : r === 1 ? MKL_RULE.second : 0; });
  }
  var scores = ps.map(function (p) { return p.sc || 0; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(function (a, b) { return b - a; });
  return ps.map(function (p) {
    var why = ['참가 ' + MKL_RULE.join], amt = MKL_RULE.join;
    var okB = Math.min(MKL_RULE.okMax, Math.floor((p.ok || 0) / MKL_RULE.okPer)); if (okB) { amt += okB; why.push('정답 ' + (p.ok || 0) + '개 +' + okB); }
    var b = 0;
    if (V.teamMode && V.standings.length) { b = bonus[p.t] || 0; if (b) why.push((b === MKL_RULE.win ? '우승 팀' : '2등 팀') + ' +' + b); }
    else if (survival) { if (p.alive) { b = MKL_RULE.win; why.push('골든벨 +' + b); } }
    else if ((p.sc || 0) > 0) { var r = scores.indexOf(p.sc || 0); b = r === 0 ? MKL_RULE.win : r <= 2 ? MKL_RULE.second : 0; if (b) why.push((r + 1) + '등 +' + b); } // 0점은 순위 보너스 없음
    amt += b;
    return { pid: p.pid, hs: p.hs, n: p.n, amt: amt, why: why.join(' · ') };
  }).sort(function (a, b) { return b.amt - a.amt || a.n.localeCompare(b.n); });
}
function mklFinalBtn() {
  if (!R || !R.cls) return '';
  var sent = R.mklSent && R.mklSent[V.gameNo];
  return '<button class="btn' + (sent ? '' : ' gold') + '" onclick="mklOpen()">' + (sent ? '💰 MKL 보냄 (다시 보기)' : '💰 MKL 주기') + '</button>';
}
async function mklOpen() {
  var plan = mklPlan();
  if (!plan.length) { toast('학급 명단으로 들어온 참가자가 없어요.'); return; }
  var old = $('mklModal'); if (old) old.remove();
  var d = document.createElement('div'); d.id = 'mklModal'; d.className = 'mklmodal';
  d.innerHTML = '<div class="mklcard"><h3>💰 MKL 주기 · ' + esc(V.name) + ' ' + V.gameNo + '번째 게임</h3>' +
    '<p class="muted" style="font-size:14px">참가 ' + MKL_RULE.join + ' · 정답 ' + MKL_RULE.okPer + '개마다 +1(최대 ' + MKL_RULE.okMax + ') · 골든벨/1등(우승 팀) +' + MKL_RULE.win + ' · 2~3등(2등 팀) +' + MKL_RULE.second +
    '. 숫자를 고칠 수 있어요. 하루 상한을 넘는 만큼은 체크보드가 덜 줘요.</p>' +
    '<div class="mkltable"><table>' + plan.map(function (r, i) {
      return '<tr><td><b>' + esc(r.n) + '</b></td><td class="muted" style="font-size:13px">' + esc(r.why) + '</td><td><input type="number" min="0" max="5" value="' + r.amt + '" data-i="' + i + '"></td><td data-res="' + i + '"></td></tr>';
    }).join('') + '</table></div>' +
    '<div class="actions" style="justify-content:flex-end"><button class="btn ghost" onclick="$(\'mklModal\').remove()">닫기</button><button class="btn gold" id="mklSend" onclick="mklSend()">체크보드로 보내기</button></div></div>';
  document.body.appendChild(d);
  MKL.plan = plan;
}
async function mklSend() {
  if (!(await mklConnect())) return;
  var btn = $('mklSend'); btn.disabled = true; btn.textContent = '보내는 중…';
  var ok = 0, sum = 0, ref = 'goldenbell:' + code + ':' + V.gameNo, why = ('🔔 골든벨 ' + V.name).slice(0, 34) + ' ' + V.gameNo + '회';
  for (var i = 0; i < MKL.plan.length; i++) {
    var r = MKL.plan[i], inp = document.querySelector('#mklModal input[data-i="' + i + '"]'), amt = Math.max(0, Math.min(5, +(inp && inp.value) || 0)), cell = document.querySelector('#mklModal [data-res="' + i + '"]');
    if (!amt) { cell.textContent = '—'; continue; }
    var res = await MKL.hub.teacherEarn(r.hs, 'goldenbell', amt, why, ref);
    cell.textContent = res.reason === 'ok' ? '✅ +' + res.got : res.reason === 'dup' ? '이미 받음' : res.reason === 'cap' ? '오늘 상한' : res.reason === 'off' ? '꺼짐' : '❌';
    if (res.reason === 'ok') { ok++; sum += res.got; }
  }
  await FB.set(rp('mklSent/' + V.gameNo), true).catch(function () {});
  btn.textContent = '보냈어요 (' + ok + '명 · ' + sum + ' MKL)';
  SFX.bell(1);
}
