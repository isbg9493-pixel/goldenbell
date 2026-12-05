/**
 * 설정 안내 페이지(setup.html) 동작 — 와글와글 팀게임과 같은 방식
 *   - 보안 규칙 복사/보기: database.rules.json 한 파일만 원본으로 쓴다(따로 복사본을 두지 않음)
 *   - firebaseConfig 읽기 → 연결 코드(apiKey.projectId.region) 만들기
 *   - 연결 시험: 익명 로그인 → 규칙 확인용 읽기 → 빠진 단계를 알려 준다
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, signInAnonymously } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { getDatabase, ref, get } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js';
import { configFromCode } from './fb.js';

$('bell').innerHTML = bellSVG(110);
let rulesText = '';
fetch('database.rules.json', { cache: 'no-store' }).then((r) => r.text()).then((t) => { rulesText = t; $('rulesBox').textContent = t; })
  .catch(() => { $('rulesBox').textContent = '규칙 파일을 불러오지 못했어요. 새로고침해 주세요.'; });

$('copyRules').addEventListener('click', () => {
  if (!rulesText) return toast('아직 불러오는 중이에요. 잠시 뒤 다시 눌러 주세요.');
  navigator.clipboard.writeText(rulesText).then(() => toast('복사했어요! 규칙 탭에 붙여 넣고 게시를 눌러 주세요.'),
    () => { $('rulesBox').hidden = false; toast('자동 복사가 막혔어요. 아래 내용을 직접 복사해 주세요.'); });
});
$('showRules').addEventListener('click', () => { $('rulesBox').hidden = !$('rulesBox').hidden; });

/** 붙여 넣은 글에서 값 뽑기 (따옴표 모양이 달라도 되게) */
function pick(text, key) {
  const m = text.match(new RegExp(key + '\\s*:\\s*["\'`]([^"\'`]+)["\'`]'));
  return m ? m[1].trim() : '';
}
function parse(text) {
  const apiKey = pick(text, 'apiKey'), projectId = pick(text, 'projectId'), databaseURL = pick(text, 'databaseURL');
  if (!apiKey || !projectId) return { err: 'apiKey와 projectId를 찾지 못했어요. 5단계의 firebaseConfig를 통째로 붙여 넣어 주세요.' };
  if (!databaseURL) return { err: 'databaseURL이 없어요. 3단계(Realtime Database 만들기)를 먼저 하고, 프로젝트 설정 화면을 새로고침한 뒤 firebaseConfig를 다시 복사해 주세요.' };
  let region = '';
  const m = databaseURL.match(/^https:\/\/([^.]+)\.([a-z0-9-]+)\.firebasedatabase\.app/);
  if (m) { if (m[1] !== projectId + '-default-rtdb') return { err: '기본 데이터베이스가 아니에요. 데이터베이스를 하나만 만들어 주세요.' }; region = m[2]; }
  else if (/^https:\/\/[^.]+\.firebaseio\.com/.test(databaseURL)) region = 'us-central1';
  else return { err: 'databaseURL 모양이 낯설어요: ' + databaseURL };
  return { code: apiKey + '.' + projectId + '.' + region, region };
}

function box(cls, html) { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; $('result').appendChild(d); return d; }
const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'timeout' })), ms));

$('test').addEventListener('click', async () => {
  const btn = $('test');
  $('result').replaceChildren();
  const p = parse($('cfg').value);
  if (p.err) return box('ng', esc(p.err));
  btn.disabled = true; btn.textContent = '시험하는 중…';
  try {
    const app = initializeApp(configFromCode(p.code), 'test-' + Date.now());
    try { await Promise.race([signInAnonymously(getAuth(app)), timeout(10000)]); }
    catch (e) {
      const c = String(e.code || e.message);
      if (/operation-not-allowed|admin-restricted/.test(c)) return box('ng', '2단계: 익명 로그인이 꺼져 있어요. Authentication → 로그인 방법 → 익명을 사용 설정해 주세요.');
      if (/api-key/.test(c)) return box('ng', 'apiKey가 맞지 않아요. firebaseConfig를 다시 복사해 주세요.');
      return box('ng', '로그인 시험에 실패했어요 (' + esc(c) + '). 인터넷과 1~2단계를 확인해 주세요.');
    }
    // 학생도 읽을 수 있는 자리(방 정보)는 읽혀야 하고, 잠금 모드 기본 규칙이면 막힌다
    try { await Promise.race([get(ref(getDatabase(app), 'roomMeta/0000')), timeout(10000)]); }
    catch (e) {
      const c = String(e.code || e.message);
      if (/permission/i.test(c)) return box('ng', '4단계: 보안 규칙이 아직 적용되지 않았어요. 규칙 탭에 붙여 넣고 "게시"를 눌렀는지 확인해 주세요.');
      return box('ng', '3단계: 데이터베이스에 닿지 않아요 (' + esc(c) + '). Realtime Database를 만들었는지, 위치가 맞는지 확인해 주세요.');
    }
    try { localStorage.setItem('gb_fb', p.code); } catch (e) {}
    const base = location.origin + location.pathname.replace(/[^/]*$/, '');
    const hostUrl = base + 'host.html?fb=' + encodeURIComponent(p.code);
    box('ok', '🎉 연결 성공! 아래 진행자 화면에서 <b>처음 비밀번호 정하기</b>를 누르고 방을 만들면 돼요.' + (p.region !== 'asia-southeast1' ? ' (위치가 싱가포르가 아니라 조금 느릴 수 있어요)' : ''));
    box('link', esc(hostUrl));
    const row = box('row', '<a class="btn gold" href="' + esc(hostUrl) + '">진행자 화면 열기</a> <button class="btn ghost" type="button" id="cpHost">주소 복사</button>');
    row.querySelector('#cpHost').onclick = () => navigator.clipboard.writeText(hostUrl).then(() => toast('진행자 주소를 복사했어요. 즐겨찾기에 넣어 두세요!'));
    box('hint', '연결 코드: ' + esc(p.code) + ' — 내가 직접 배포한 사이트라면 js/config.js에 넣어 두면 주소가 짧아져요.');
    SFX.unlock(); SFX.bell(1); FX.confetti(120);
  } finally {
    btn.disabled = false; btn.textContent = '연결 시험하기';
  }
});
