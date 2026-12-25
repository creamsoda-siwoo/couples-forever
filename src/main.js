// 앱 진입점: 화면 전환, 캐릭터 생성, 패널(커플/게시판/접속자/1:1 채팅), 소켓 이벤트
import * as THREE from 'three';
import './style.css';
import { rpc, register, login, logout as signOut, currentSession, supabase } from './api.js';
import { Net } from './net.js';
import { enrichCouple } from './couple-math.js';
import { HeartHunt } from './hearts.js';
import { fortuneOf, compatibility, composePhoto, todayKey } from './fun.js';
import { Avatar, DEFAULT_LOOK } from './avatar.js';
import { World } from './world.js';
import { Game } from './game.js';
import { seasonOf, SEASONS, specialDay, hourOf, dayState } from './season.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

/** 안전한 DOM 생성 (사용자 입력은 항상 textContent 로) */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

const state = { user: null, character: null, couple: null, requests: [], options: null, players: [] };
let world, game, net, hunt;
const isMobile = matchMedia('(pointer: coarse)').matches;

// ───────────────────────── 공통 UI ─────────────────────────
/** null/false 를 건너뛰고 자식 교체 */
function fill(el, ...kids) {
  el.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
}
function toast(text, kind = '') {
  const t = h('div', { class: `toast ${kind}` }, text);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 3800);
}
function show(id) {
  for (const s of ['#auth-screen', '#creator-screen', '#hud']) $(s).classList.toggle('hidden', s !== id);
}
function openModal(...content) {
  const card = $('#modal-card');
  fill(card, ...content);
  $('#modal').classList.remove('hidden');
}
function closeModal() { $('#modal').classList.add('hidden'); }
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });

const fmtDate = (s) => s.replaceAll('-', '.');
const dLabel = (n) => (n === 0 ? 'D-DAY' : n > 0 ? `D-${n}` : `D+${-n}`);
const timeOf = (t) => new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
const dateOf = (t) => new Date(t).toLocaleDateString('ko-KR');
const genderIcon = (g) => (g === 'M' ? '👨' : '👩');
const CAT_NAMES = { free: '자유', love: '연애상담', date: '데이트코스', question: '질문' };

// ───────────────────────── 로그인 ─────────────────────────
let authMode = 'login';
$$('.tab').forEach((b) => b.addEventListener('click', () => {
  authMode = b.dataset.mode;
  $$('.tab').forEach((x) => x.classList.toggle('active', x === b));
  $('#auth-form button').textContent = authMode === 'login' ? '입장하기' : '가입하고 시작하기';
}));
$('#auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  $('#auth-error').textContent = '';
  try {
    const btn = $('#auth-form button');
    btn.disabled = true;
    try {
      if (authMode === 'register') await register(f.get('username'), f.get('password'));
      else await login(f.get('username'), f.get('password'));
    } finally { btn.disabled = false; }
    await boot();
  } catch (err) { $('#auth-error').textContent = err.message; }
});

// ───────────────────────── 캐릭터 만들기 ─────────────────────────
const PALETTES = {
  skin: ['#ffe5d4', '#ffd9c2', '#f4c29f', '#e0a983', '#c68863', '#8d5a3c'],
  hair_color: ['#1f1a1a', '#5a3825', '#8b5a2b', '#d9a35b', '#f2d16b', '#e8e8e8', '#ff8fb1', '#7a6cff', '#3fa7a0'],
  top_color: ['#ff8fb1', '#ffffff', '#ffd23f', '#7bd389', '#5b9bff', '#b28dff', '#ff6b6b', '#2f3542'],
  bottom_color: ['#5b6ee1', '#2f3542', '#c9b79c', '#ff8fb1', '#ffffff', '#6b4a32', '#3fa7a0'],
};
const HAIR_NAMES = {
  short: '숏컷', twoblock: '투블럭', comma: '쉼표머리', dandy: '댄디컷', slick: '포마드', curly: '곱슬펌', buzz: '반삭', spiky: '삐죽머리',
  long: '긴머리', wave: '웨이브', hime: '히메컷', ponytail: '포니테일', braid: '땋은머리', bob: '단발', pixie: '픽시컷',
  twin: '양갈래', bun: '똥머리', spacebun: '양쪽 똥머리',
};
const MALE_HAIR = ['short', 'twoblock', 'comma', 'dandy', 'slick', 'curly', 'buzz', 'spiky'];
const FEMALE_HAIR = ['long', 'wave', 'hime', 'ponytail', 'braid', 'bob', 'pixie', 'twin', 'bun', 'spacebun'];
const ACC_NAMES = { none: '없음', cap: '모자', ribbon: '리본', glasses: '안경', beanie: '비니', flower: '꽃핀', crown: '왕관' };

let look = { ...DEFAULT_LOOK };
let preview = null;

function setupPreview() {
  if (preview) return;
  const box = $('#preview-canvas');
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  box.append(renderer.domElement);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
  cam.position.set(0, 1.6, 8);
  cam.lookAt(0, 1.05, 0);
  scene.add(new THREE.HemisphereLight('#ffffff', '#ffc0d0', 1.4));
  const d = new THREE.DirectionalLight('#ffffff', 1.6);
  d.position.set(3, 5, 4);
  scene.add(d);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1.1, 40), new THREE.MeshStandardMaterial({ color: '#ffd1df' }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const avatar = new Avatar(look);
  scene.add(avatar.group);
  let rotY = 0.4, drag = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { drag = e.clientX; });
  addEventListener('pointerup', () => { drag = null; });
  addEventListener('pointermove', (e) => { if (drag !== null) { rotY += (e.clientX - drag) * 0.01; drag = e.clientX; } });
  const resize = () => {
    const w = box.clientWidth, hh = box.clientHeight;
    if (!w || !hh) return;
    renderer.setSize(w, hh);
    cam.aspect = w / hh;
    cam.updateProjectionMatrix();
  };
  const clock = new THREE.Clock();
  preview = { avatar, renderer };
  renderer.setAnimationLoop(() => {
    if ($('#creator-screen').classList.contains('hidden')) return;
    resize();
    const dt = clock.getDelta();
    if (drag === null) rotY += dt * 0.4;
    avatar.group.rotation.y = rotY;
    avatar.update(dt, false);
    renderer.render(scene, cam);
  });
}

function renderCreator() {
  const form = $('#creator-form');
  for (const field of ['skin', 'hair_color', 'top_color', 'bottom_color']) {
    const box = $(`.swatches[data-field="${field}"]`, form);
    const custom = h('input', { type: 'color', value: look[field], title: '직접 고르기', oninput: (e) => { look[field] = e.target.value; refresh(); } });
    box.replaceChildren(...PALETTES[field].map((c) => h('button', {
      type: 'button', style: `background:${c}`, class: c === look[field] ? 'on' : '', title: c,
      onclick: () => { look[field] = c; refresh(); },
    })), custom);
  }
  $('[data-field="hair_style"]', form).replaceChildren(...Object.entries(HAIR_NAMES).map(([v, n]) =>
    h('button', { type: 'button', class: look.hair_style === v ? 'on' : '', onclick: () => { look.hair_style = v; refresh(); } }, n)));
  $('[data-field="accessory"]', form).replaceChildren(...Object.entries(ACC_NAMES).map(([v, n]) =>
    h('button', { type: 'button', class: look.accessory === v ? 'on' : '', onclick: () => { look.accessory = v; refresh(); } }, n)));
  $$('[data-field="gender"] button', form).forEach((b) => {
    b.classList.toggle('on', b.dataset.v === look.gender);
    b.onclick = () => { look.gender = b.dataset.v; refresh(); };
  });
}
function refresh() {
  renderCreator();
  preview?.avatar.build(look);
}
const pick = (a) => a[Math.floor(Math.random() * a.length)];
$('#creator-random').addEventListener('click', () => {
  look = {
    ...look,
    gender: look.gender,
    skin: pick(PALETTES.skin), hair_color: pick(PALETTES.hair_color), top_color: pick(PALETTES.top_color),
    bottom_color: pick(PALETTES.bottom_color), hair_style: pick(look.gender === 'M' ? MALE_HAIR : FEMALE_HAIR), accessory: pick(Object.keys(ACC_NAMES)),
  };
  refresh();
});
$('#creator-cancel').addEventListener('click', () => show('#hud'));

function openCreator(editing) {
  const c = state.character;
  look = c ? { ...c } : { ...DEFAULT_LOOK };
  $('#creator-title').textContent = editing ? '캐릭터 꾸미기' : '나의 캐릭터 만들기';
  $('#creator-cancel').classList.toggle('hidden', !editing);
  $('#creator-form [name=nickname]').value = c?.nickname ?? '';
  $('#creator-form [name=bio]').value = c?.bio ?? '';
  $('#creator-error').textContent = '';
  show('#creator-screen');
  setupPreview();
  refresh();
}

$('#creator-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  $('#creator-error').textContent = '';
  try {
    const p = { ...look, nickname: f.get('nickname'), bio: f.get('bio') };
    delete p.id; delete p.partner; delete p.likes; delete p.likedByMe; delete p.likesMe;
    const saved = await rpc('cf_save_character', { p });
    const first = !state.character;
    state.character = saved;
    if (first || !net) await enterPlaza();
    else { game?.updateMe(saved); show('#hud'); toast('캐릭터를 꾸몄어요! ✨'); }
  } catch (err) { $('#creator-error').textContent = err.message; }
});

// ───────────────────────── 광장 입장 ─────────────────────────
async function enterPlaza() {
  show('#hud');
  if (!world) {
    world = new World($('#stage'));
    const clock = new THREE.Clock();
    world.renderer.setAnimationLoop(() => {
      const dt = Math.min(0.05, clock.getDelta());
      game?.update(dt);
      hunt?.update(dt, game?.myPos);
      updateWishButton();
      world.update(dt, game?.me?.avatar.group.position);
      world.render();
    });
    // 실시간 계절/시간 반영 (20초마다 하늘·빛 갱신)
    setInterval(() => world.refreshEnvironment(), 20_000);
    setInterval(updateEnvPill, 1000);
  }
  updateEnvPill();
  connectNet();
  renderCoupleMini();
  await loadPlazaHistory();
}

// 광장에서 애인과 함께 있으면 1분마다 신호 → 두 사람 모두 보내면 호감도 +1 (DB 가 판정)
setInterval(() => {
  if (state.couple && game && game.partnerDistance() < 8 && !document.hidden) rpc('cf_together_tick').catch(() => {});
}, 60_000);

function updateEnvPill() {
  const now = new Date();
  const s = seasonOf(now);
  const ds = dayState(s, hourOf(now));
  const icon = ds.isNight ? '🌙' : ds.dusk > 0.4 ? '🌇' : '☀️';
  const dateTxt = now.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });
  const timeTxt = now.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  $('#env-pill').textContent = innerWidth < 560
    ? `${SEASONS[s].emoji} ${SEASONS[s].name} ${icon} ${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`
    : `${SEASONS[s].emoji} ${SEASONS[s].name} · ${dateTxt} ${icon} ${timeTxt}`;
  const sp = specialDay(now);
  $('#special-pill').classList.toggle('hidden', !sp);
  if (sp) $('#special-pill').textContent = sp;
}

function connectNet() {
  net = new Net(state.user.id);
  game = new Game(world, net, {
    onPlayerClick: openProfile,
    onPlayers: (list) => { state.players = list; $('#online-count').textContent = list.length; if (panel === 'people') renderPeople(); },
    onEnter: () => { openChat(); $('#plaza-input').focus(); },
    onTogether: () => renderCoupleMini(),
    onToast: (t) => toast(t),
    onEmote: (type) => {
      // 애인 옆에서 포옹하면 호감도 +3 (5분에 한 번, DB 가 판정)
      if (type === 'hug' && state.couple && game.partnerDistance() < 3.2) rpc('cf_hug').catch(() => {});
    },
  });
  bindNetEvents();
  hunt = new HeartHunt(world, net, { onPick: collectHeart });
  if (import.meta.env.DEV) window.__cf = { game, hunt, world, net }; // 개발 중 테스트용
  net.connect(state.character);
  rpc('cf_heart_ranking').then((r) => setHeartCount(r.mine)).catch(() => {});
}

// ───────────────────────── 💗 황금 하트 줍기 ─────────────────────────
function setHeartCount(n) {
  state.hearts = n;
  $('#heart-pill').textContent = `💗 ${n}`;
}
async function collectHeart(h) {
  try {
    const r = await rpc('cf_collect_heart', { p_slot: h.slot });
    setHeartCount(r.count);
    $('#heart-pill').classList.remove('pop'); void $('#heart-pill').offsetWidth; $('#heart-pill').classList.add('pop');
    if (r.count === 1) toast('💗 황금 하트를 주웠어요! 광장 곳곳에 20초마다 새로 생겨요', 'love');
    else if (r.count % 10 === 0) toast(`🏆 오늘 하트 ${r.count}개 달성!`, 'love');
  } catch (e) { toast(e.message); }
}
async function openHeartRanking() {
  let r;
  try { r = await rpc('cf_heart_ranking'); } catch (e) { toast(e.message); return; }
  setHeartCount(r.mine);
  const medal = (i) => ['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`;
  openModal(
    h('h3', {}, '👑 오늘의 하트왕'),
    h('p', { class: 'muted' }, '광장에 떠 있는 황금 하트를 주워 보세요! 커플은 하루 10개까지 호감도도 +1 씩 올라요.'),
    r.top.length
      ? h('ol', { class: 'rank-list' }, ...r.top.map((u, i) => h('li', { class: u.id === state.user.id ? 'me' : '' },
        h('span', {}, medal(i)), h('b', {}, `${genderIcon(u.gender)} ${u.nickname}`), h('span', {}, `💗 ${u.count}`))))
      : h('p', { class: 'muted' }, '아직 아무도 하트를 줍지 않았어요. 첫 번째 주인공이 되어 보세요!'),
    h('p', {}, `내 기록: 💗 ${r.mine}개`),
    h('button', { class: 'btn', onclick: closeModal }, '닫기'),
  );
}

// ───────────────────────── 🪙 소원 분수 ─────────────────────────
let wishing = false;
function updateWishButton() {
  const p = game?.myPos;
  const near = !!p && Math.hypot(p.x, p.z) < 9.5;
  $('#wish-btn').classList.toggle('hidden', !near || wishing);
}
function makeWish() {
  if (wishing || !game?.me) return;
  wishing = true;
  const key = `cf-wish-${state.user.id}-${todayKey()}`;
  const again = !!localStorage.getItem(key);
  game.emote('wave');
  world.tossCoin(game.myPos, () => {
    localStorage.setItem(key, '1');
    const f = fortuneOf(state.user.id);
    setTimeout(() => {
      wishing = false;
      openModal(
        h('div', { class: 'fortune' },
          h('div', { class: 'fortune-emoji' }, f.emoji),
          h('h3', {}, again ? '오늘의 연애운 (다시 보기)' : '🪙 퐁당! 오늘의 연애운'),
          h('div', { class: 'fortune-score' }, `${f.score}점`),
          h('p', {}, f.text),
          h('div', { class: 'fortune-lucky' },
            h('span', {}, '행운의 색 ', h('i', { class: 'swatch', style: `background:${f.color}` }), ` ${f.colorName}`),
            h('span', {}, `행운의 장소 📍 ${f.spot}`)),
          h('p', { class: 'muted' }, '연애운은 하루에 한 번 바뀌어요.')),
        h('button', { class: 'btn primary', onclick: closeModal }, '좋아요!'),
      );
    }, 350);
  });
}
$('#wish-btn').addEventListener('click', makeWish);

// ───────────────────────── 📸 커플 사진 ─────────────────────────
function takePhoto() {
  if (!world) return;
  world.render();
  const now = new Date();
  const s = SEASONS[seasonOf(now)];
  const c = state.couple;
  const title = c ? `${state.character.nickname} ♥ ${c.partner.nickname} · D+${c.dday}` : `${state.character.nickname}의 광장 산책`;
  const subtitle = `${now.toLocaleDateString('ko-KR')} · ${s.emoji} ${s.name} · Couples Forever`;
  const photo = composePhoto(world.renderer.domElement, { title, subtitle });
  const url = photo.toDataURL('image/jpeg', 0.92);
  const flash = $('#flash');
  flash.classList.remove('on'); void flash.offsetWidth; flash.classList.add('on');
  const fileName = `couples-forever-${todayKey()}.jpg`;
  const shareBtn = h('button', { class: 'btn ghost', onclick: () => photo.toBlob(async (blob) => {
    const file = new File([blob], fileName, { type: 'image/jpeg' });
    try { await navigator.share({ files: [file], title: 'Couples Forever' }); } catch { /* 취소 */ }
  }, 'image/jpeg', 0.92) }, '📤 공유');
  const canShare = navigator.canShare?.({ files: [new File([new Blob()], fileName, { type: 'image/jpeg' })] });
  openModal(
    h('h3', {}, '📸 찰칵!'),
    h('img', { class: 'photo', src: url, alt: '광장 사진' }),
    h('p', { class: 'muted' }, c ? '애인과 나란히 서서 찍으면 더 예뻐요 💕' : '친구들과 모여서 찍어 보세요!'),
    h('div', { class: 'btn-row' },
      h('a', { class: 'btn primary', href: url, download: fileName }, '💾 저장'),
      canShare ? shareBtn : null,
      h('button', { class: 'btn', onclick: closeModal }, '닫기')),
  );
}
$('#photo-btn').addEventListener('click', takePhoto);
$('#heart-pill').addEventListener('click', openHeartRanking);

async function refreshCouple() {
  state.couple = enrichCouple(await rpc('cf_couple').catch(() => state.couple && null));
  return state.couple;
}

function bindNetEvents() {
  net.on('status', (s) => $('#net-status').classList.toggle('hidden', s === 'online'));
  net.on('chat:plaza', (m) => {
    appendPlaza(m);
    if (m.fromId) game.showBubble(m.fromId, m.body);
    else toast(m.body, 'love'); // 시스템 공지 (커플 탄생 등)
  });
  net.on('chat:dm', (m) => {
    const other = m.fromId === state.user.id ? m.toId : m.fromId;
    if (panel === 'dm' && dmWith?.id === other) appendDm(m);
    else if (m.fromId !== state.user.id) {
      $('#dm-dot').classList.remove('hidden');
      toast(`💌 ${m.fromName}: ${m.body.slice(0, 30)}`);
    }
    if (panel === 'dm' && !dmWith) renderDmList();
  });
  net.on('like', ({ from, mutual }) => {
    toast(mutual ? `💞 ${from.nickname}님과 서로 호감! 커플 신청을 해 보세요` : `💗 ${from.nickname}님이 호감을 보냈어요`, 'love');
  });
  net.on('couple:request', (r) => {
    state.requests = [r, ...state.requests.filter((x) => x.id !== r.id)];
    $('#couple-dot').classList.remove('hidden');
    showRequestModal(r);
  });
  net.on('couple:response', (r) => {
    state.requests = state.requests.filter((x) => x.id !== r.request.id);
    if (!r.accepted) toast(`💔 ${r.request.to.nickname}님이 커플 신청을 거절했어요`);
    if (panel === 'couple') renderCouple();
  });
  net.on('couple:cancelled', (r) => {
    state.requests = state.requests.filter((x) => x.id !== r.id);
    if (panel === 'couple') renderCouple();
  });
  net.on('couple:ended', ({ by }) => toast(`💔 ${by}님과의 커플이 해제되었어요`));
  net.on('couple:update', async ({ reason, gained }) => {
    const before = state.couple;
    const summary = await refreshCouple();
    if (reason === 'formed' && summary) {
      state.requests = [];
      closeModal();
      toast(`💘 ${summary.partner.nickname}님과 커플이 되었어요! D+1 시작!`, 'love');
      game?.updateMe({ partner: { id: summary.partner.id, nickname: summary.partner.nickname } });
    }
    if (reason === 'ended') game?.updateMe({ partner: null });
    if (gained && summary) {
      const why = { chat: '대화', together: '함께 산책', hug: '포옹', checkin: '출석', heart: '하트 줍기' }[reason] ?? '';
      if (reason !== 'chat' || summary.affection % 5 === 0) toast(`💗 ${why} 호감도 +${gained}`, 'love');
      if (before && summary.level.level > before.level.level) toast(`🎉 커플 레벨 UP! ${summary.level.emoji} ${summary.level.name}`, 'love');
    }
    renderCoupleMini();
    if (panel === 'couple') renderCouple(true);
  });
  net.on('post:new', (p) => {
    if (p.authorId === state.user.id) return;
    if (panel === 'board' && !viewingPost) loadBoard();
    else $('#board-dot').classList.remove('hidden');
    appendSys(`📋 새 글: ${p.title} — ${p.author}`);
  });
  net.on('post:comment', ({ postId }) => {
    if (panel === 'board' && viewingPost === postId) openPost(postId, true);
  });
}

// ───────────────────────── 광장 채팅 ─────────────────────────
async function loadPlazaHistory() {
  const msgs = await rpc('cf_plaza_history').catch(() => []);
  $('#plaza-log').replaceChildren();
  msgs.forEach(appendPlaza);
  appendSys(`🌸 ${state.character.nickname}님, 광장에 오신 걸 환영해요! 다른 사람을 클릭해 말을 걸어 보세요.`);
}
function scrollBottom(el) { el.scrollTop = el.scrollHeight; }
function appendPlaza(m) {
  const log = $('#plaza-log');
  if (!m.fromId) { appendSys(m.body); return; }
  log.append(h('div', { class: 'line' },
    h('b', { class: m.fromGender === 'M' ? 'm' : 'f', onclick: () => openProfile(m.fromId) }, m.fromName ?? '?'),
    ` ${m.body}`));
  while (log.children.length > 150) log.firstChild.remove();
  scrollBottom(log);
}
function appendSys(text) {
  const log = $('#plaza-log');
  log.append(h('div', { class: 'sys' }, text));
  scrollBottom(log);
}
$('#plaza-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#plaza-input');
  const body = input.value.trim();
  if (!body) { input.blur(); return; }
  input.value = '';
  rpc('cf_send_message', { p_to: null, p_body: body }).catch((err) => { toast(err.message); input.value = body; });
});
$('#plaza-input').addEventListener('keydown', (e) => { if (e.key === 'Escape') e.target.blur(); });
$$('.emote-bar button').forEach((b) => b.addEventListener('click', () => game?.emote(b.dataset.emote)));

// ───────────────────────── 프로필 모달 ─────────────────────────
function compatBox(id, p) {
  const box = h('div', { class: 'compat' });
  const run = () => {
    const c = compatibility(state.user.id, id);
    fill(box,
      h('div', { class: 'compat-top' }, h('b', {}, `💞 ${state.character.nickname} × ${p.nickname}`), h('span', { class: 'compat-score' }, '0%')),
      h('div', { class: 'bar' }, h('i', { style: 'width:0%' })),
      h('p', { class: 'muted' }, c.msg));
    const bar = box.querySelector('.bar i'), num = box.querySelector('.compat-score');
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / 1200), v = Math.round(c.score * (1 - (1 - k) ** 3));
      bar.style.width = `${v}%`; num.textContent = `${v}%`;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  fill(box, h('button', { class: 'btn ghost', onclick: run }, '💞 궁합 보기'));
  return box;
}

async function openProfile(id) {
  if (id === state.user.id) { openCreator(true); return; }
  let p;
  try { p = await rpc('cf_profile', { p_id: id }); } catch (e) { toast(e.message); return; }
  const meChar = state.character;
  const canCouple = !state.couple && !p.partner && meChar && meChar.gender !== p.gender;
  const pendingSent = state.requests.find((r) => r.status === 'pending' && r.from.id === state.user.id && r.to.id === id);
  const likeBtn = h('button', { class: 'btn ghost', onclick: async () => {
    try {
      const r = await rpc('cf_toggle_like', { p_id: id });
      likeBtn.textContent = r.liked ? '💗 호감 보냄' : '🤍 호감 보내기';
      if (r.mutual) toast('💞 서로 호감이에요! 커플 신청을 해 보세요', 'love');
    } catch (e) { toast(e.message); }
  } }, p.likedByMe ? '💗 호감 보냄' : '🤍 호감 보내기');

  let coupleArea = null;
  if (p.partner) coupleArea = h('p', { class: 'muted' }, `💕 ${p.partner.nickname}님과 커플이에요`);
  else if (pendingSent) coupleArea = h('p', { class: 'muted' }, '💌 커플 신청을 보냈어요. 답을 기다리는 중…');
  else if (canCouple) {
    const msg = h('input', { placeholder: '함께 하고 싶은 한마디 (선택)', maxlength: 100 });
    coupleArea = h('div', { style: 'display:grid;gap:8px' }, msg,
      h('button', { class: 'btn primary', onclick: async () => {
        try {
          const r = await rpc('cf_request_couple', { p_to: id, p_message: msg.value });
          state.requests.unshift(r);
          toast(`💌 ${p.nickname}님에게 커플 신청을 보냈어요!`, 'love');
          closeModal();
        } catch (e) { toast(e.message); }
      } }, '💍 커플 신청하기'));
  } else if (meChar && meChar.gender === p.gender) {
    coupleArea = h('p', { class: 'muted' }, '커플 신청은 이성에게만 할 수 있어요.');
  }

  openModal(
    h('div', { class: 'profile-head' },
      h('div', { class: `avatar-dot ${p.gender === 'M' ? 'm' : 'f'}` }, genderIcon(p.gender)),
      h('h3', {}, p.nickname, ' ', h('small', {}, `💗 ${p.likes}`))),
    p.bio ? h('p', {}, p.bio) : h('p', { class: 'muted' }, '소개가 아직 없어요.'),
    p.likesMe ? h('p', { class: 'muted' }, '💗 이 분이 나에게 호감을 보냈어요!') : null,
    compatBox(id, p),
    h('div', { class: 'btn-row' },
      likeBtn,
      h('button', { class: 'btn ghost', onclick: () => { closeModal(); openDm({ id, nickname: p.nickname, gender: p.gender }); } }, '💌 1:1 채팅'),
      h('button', { class: 'btn ghost', onclick: () => { closeModal(); game.walkTo(id); } }, '🚶 다가가기')),
    coupleArea,
    h('button', { class: 'btn', onclick: closeModal }, '닫기'),
  );
}

function showRequestModal(r) {
  openModal(
    h('h3', {}, '💌 커플 신청이 도착했어요!'),
    h('p', {}, h('b', {}, r.from.nickname), '님이 커플이 되고 싶대요.'),
    r.message ? h('p', { class: 'section' }, `“${r.message}”`) : null,
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn ghost', onclick: () => respond(r.id, false) }, '다음에요'),
      h('button', { class: 'btn primary', onclick: () => respond(r.id, true) }, '💘 수락하기')),
    h('button', { class: 'btn ghost sm', onclick: () => openProfile(r.from.id) }, '프로필 보기'),
  );
}
async function respond(id, accept) {
  try {
    await rpc('cf_respond_request', { p_id: id, p_accept: accept });
    state.requests = state.requests.filter((x) => x.id !== id);
    closeModal();
    if (!accept) toast('신청을 거절했어요');
    if (panel === 'couple') renderCouple();
  } catch (e) { toast(e.message); closeModal(); }
}

// ───────────────────────── 사이드 패널 ─────────────────────────
let panel = null;
let viewingPost = null;
let dmWith = null;
function openPanel(name) {
  panel = name;
  $('#panel').classList.remove('hidden');
  const titles = { couple: '💑 우리 커플', board: '📋 게시판', people: '👥 광장 사람들', dm: '💌 1:1 채팅' };
  $('#panel-title').textContent = titles[name];
  if (name === 'couple') { $('#couple-dot').classList.add('hidden'); renderCouple(); }
  if (name === 'board') { $('#board-dot').classList.add('hidden'); viewingPost = null; loadBoard(); }
  if (name === 'people') renderPeople();
  if (name === 'dm') { $('#dm-dot').classList.add('hidden'); dmWith = null; renderDmList(); }
}
function closePanel() { panel = null; dmWith = null; viewingPost = null; $('#panel').classList.add('hidden'); }
$('#panel-close').addEventListener('click', closePanel);
$$('[data-panel]').forEach((b) => b.addEventListener('click', () => (panel === b.dataset.panel ? closePanel() : openPanel(b.dataset.panel))));
$('#edit-char').addEventListener('click', () => openCreator(true));
$('#logout').addEventListener('click', () => logout());
const body = () => $('#panel-body');

// ── 커플 미니 HUD ──
function renderCoupleMini() {
  const box = $('#couple-mini');
  const c = state.couple;
  if (!c) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  box.onclick = () => openPanel('couple');
  fill(box,
    h('div', { class: 'names' }, c.me.nickname, h('em', {}, ' ♥ '), c.partner.nickname),
    h('div', { class: 'dday' }, `D+${c.dday}`),
    h('div', { class: 'muted' }, `${c.level.emoji} Lv.${c.level.level} ${c.level.name} · 💗 ${c.affection}`),
    h('div', { class: 'bar' }, h('i', { style: `width:${Math.round(c.level.progress * 100)}%` })),
    game?.together ? h('div', { class: 'together' }, '💞 함께 산책 중 — 1분마다 호감도 +1') : null,
  );
}

// ── 커플 패널 ──
async function renderCouple(skipFetch = false) {
  if (!skipFetch) await refreshCouple();
  const c = state.couple;
  if (!c) return renderSingle();
  renderCoupleMini();

  const startInput = h('input', { type: 'date', value: c.startedOn, max: c.today });
  const evTitle = h('input', { placeholder: '예) 제주도 여행 ✈️', maxlength: 30 });
  const evDate = h('input', { type: 'date', value: c.today });

  fill(body(), 
    h('div', { class: 'couple-hero' },
      h('div', { class: 'names' }, c.me.nickname, h('em', {}, '♥'), c.partner.nickname),
      h('div', { class: 'big-dday' }, `D+${c.dday}`),
      h('div', { class: 'muted' }, `${fmtDate(c.startedOn)}부터 함께`)),

    h('div', { class: 'section' },
      h('h4', {}, '💗 호감도'),
      h('div', { class: 'level' }, h('b', {}, `${c.level.emoji} Lv.${c.level.level} ${c.level.name}`), h('span', {}, `${c.affection}점`)),
      h('div', { class: 'bar' }, h('i', { style: `width:${Math.round(c.level.progress * 100)}%` })),
      h('p', { class: 'muted' }, c.level.next ? `다음 단계 「${c.level.next.name}」까지 ${c.level.next.min - c.affection}점` : '최고 단계에 도달했어요! 👑'),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn primary', disabled: c.checkedInToday, onclick: checkin },
          c.checkedInToday ? '✅ 오늘 출석 완료' : '💌 오늘의 출석 (+5)')),
      h('p', { class: 'muted' }, c.partnerCheckedInToday ? `💕 ${c.partner.nickname}님도 오늘 출석했어요` : `${c.partner.nickname}님은 아직 출석 전이에요 (둘 다 하면 보너스 +5)`),
      h('p', { class: 'muted' }, '호감도 올리는 법: 출석 +5 · 1:1 대화 +1(하루 20) · 광장에서 함께 있기 1분 +1 · 옆에서 포옹 🤗 +3')),

    h('div', { class: 'section' },
      h('h4', {}, '🎉 다가오는 기념일'),
      h('div', { class: 'list' }, ...c.anniversaries.map((a) =>
        h('div', { class: 'item' }, h('span', {}, `${a.title} · ${fmtDate(a.date)}`), h('span', { class: 'd' }, dLabel(a.dLeft)))))),

    h('div', { class: 'section' },
      h('h4', {}, '📅 우리의 디데이'),
      c.events.length ? h('div', { class: 'list' }, ...c.events.map((ev) =>
        h('div', { class: 'item' },
          h('span', {}, `${ev.title} · ${fmtDate(ev.date)}`),
          h('span', {}, h('span', { class: 'd' }, dLabel(ev.dLeft)), ' ',
            h('button', { class: 'icon-btn sm', title: '삭제', onclick: () => delEvent(ev.id) }, '✕')))))
        : h('p', { class: 'muted' }, '여행, 생일, 콘서트… 함께 기다릴 날을 등록해 보세요.'),
      h('form', { class: 'inline-form', onsubmit: async (e) => {
        e.preventDefault();
        try { state.couple = enrichCouple(await rpc('cf_add_event', { p_title: evTitle.value, p_date: evDate.value || null })); renderCouple(true); }
        catch (err) { toast(err.message); }
      } }, evTitle, evDate, h('button', { class: 'btn primary sm' }, '추가'))),

    h('div', { class: 'section' },
      h('h4', {}, '⚙️ 설정'),
      h('p', { class: 'muted' }, '실제로 사귀기 시작한 날로 바꿀 수 있어요 (사귄 날 = D+1)'),
      h('form', { class: 'inline-form', onsubmit: async (e) => {
        e.preventDefault();
        try { state.couple = enrichCouple(await rpc('cf_set_start', { p_date: startInput.value || null })); toast('처음 만난 날을 바꿨어요'); renderCouple(true); renderCoupleMini(); }
        catch (err) { toast(err.message); }
      } }, startInput, h('button', { class: 'btn ghost sm' }, '시작일 변경')),
      h('div', { class: 'btn-row', style: 'margin-top:10px' },
        h('button', { class: 'btn ghost', onclick: () => { openDm({ id: c.partner.id, nickname: c.partner.nickname, gender: c.partner.gender }); } }, `💌 ${c.partner.nickname}에게 메시지`),
        h('button', { class: 'btn danger', onclick: confirmBreakup }, '💔 헤어지기'))),
  );
}

function renderSingle() {
  const received = state.requests.filter((r) => r.to.id === state.user.id);
  const sent = state.requests.filter((r) => r.from.id === state.user.id);
  fill(body(), 
    h('div', { class: 'couple-hero' },
      h('div', { class: 'big-dday' }, '💌'),
      h('div', { class: 'names' }, '아직 솔로예요'),
      h('p', { class: 'muted' }, '광장에서 마음에 드는 이성을 클릭해 호감을 보내고 커플 신청을 해 보세요. 상대가 수락하면 커플이 되고 D+1이 시작돼요!')),
    h('div', { class: 'section' },
      h('h4', {}, '📥 받은 신청'),
      received.length ? h('div', { class: 'list' }, ...received.map((r) =>
        h('div', { class: 'item' }, h('span', {}, `${r.from.nickname}${r.message ? ` — “${r.message}”` : ''}`),
          h('span', {},
            h('button', { class: 'btn primary sm', onclick: () => respond(r.id, true) }, '수락'), ' ',
            h('button', { class: 'btn ghost sm', onclick: () => respond(r.id, false) }, '거절')))))
        : h('p', { class: 'muted' }, '받은 신청이 없어요.')),
    h('div', { class: 'section' },
      h('h4', {}, '📤 보낸 신청'),
      sent.length ? h('div', { class: 'list' }, ...sent.map((r) =>
        h('div', { class: 'item' }, h('span', {}, `${r.to.nickname} · 답장 대기 중`),
          h('button', { class: 'btn ghost sm', onclick: async () => {
            try { await rpc('cf_cancel_request', { p_id: r.id }); state.requests = state.requests.filter((x) => x.id !== r.id); renderSingle(); }
            catch (e) { toast(e.message); }
          } }, '취소'))))
        : h('p', { class: 'muted' }, '보낸 신청이 없어요.')),
  );
}

async function checkin() {
  try {
    const r = await rpc('cf_checkin');
    if (r.bothToday) toast('💞 둘 다 출석! 보너스 호감도!', 'love');
  } catch (e) { toast(e.message); }
}
async function delEvent(id) {
  try { state.couple = enrichCouple(await rpc('cf_delete_event', { p_id: id })); renderCouple(true); } catch (e) { toast(e.message); }
}
function confirmBreakup() {
  openModal(
    h('h3', {}, '💔 정말 헤어질까요?'),
    h('p', { class: 'muted' }, '커플이 해제되고 호감도와 디데이가 사라져요. 되돌릴 수 없어요.'),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn ghost', onclick: closeModal }, '아니요'),
      h('button', { class: 'btn danger', onclick: async () => {
        try { await rpc('cf_break_up'); closeModal(); state.couple = null; renderCouple(true); renderCoupleMini(); } catch (e) { toast(e.message); }
      } }, '헤어지기')),
  );
}

// ── 접속자 ──
function renderPeople() {
  const others = state.players.filter((p) => p.id !== state.user.id);
  fill(body(), 
    h('p', { class: 'muted' }, `지금 광장에 ${state.players.length}명이 있어요.`),
    ...(others.length ? others.map((p) => h('div', { class: 'person', onclick: () => openProfile(p.id) },
      h('div', { class: `avatar-dot ${p.gender === 'M' ? 'm' : 'f'}` }, genderIcon(p.gender)),
      h('div', { class: 'meta' }, h('b', {}, p.nickname), h('small', {}, p.partner ? `💕 ${p.partner.nickname}님과 커플` : (p.bio || '소개 없음'))),
      h('button', { class: 'btn ghost sm', onclick: (e) => { e.stopPropagation(); game.walkTo(p.id); } }, '🚶')))
      : [h('p', { class: 'muted' }, '아직 아무도 없어요. 친구에게 링크를 공유해 보세요!')]),
  );
}

// ── 1:1 채팅 ──
async function renderDmList() {
  const list = await rpc('cf_conversations').catch(() => []);
  if (panel !== 'dm' || dmWith) return;
  fill(body(), 
    h('p', { class: 'muted' }, '광장에서 사람을 클릭하거나 아래 대화를 골라 주세요.'),
    ...(list.length ? list.map((c) => h('div', { class: 'person', onclick: () => openDm({ id: c.userId, nickname: c.nickname }) },
      h('div', { class: 'avatar-dot f' }, '💌'),
      h('div', { class: 'meta' }, h('b', {}, c.nickname), h('small', {}, c.last.body))))
      : [h('p', { class: 'muted' }, '아직 대화가 없어요.')]),
  );
}

async function openDm(user) {
  if (panel !== 'dm') openPanel('dm');
  dmWith = user;
  $('#panel-title').textContent = `💌 ${user.nickname}`;
  const log = h('div', { class: 'dm-log', id: 'dm-log' });
  const input = h('input', { maxlength: 300, placeholder: '메시지를 입력하세요', autocomplete: 'off' });
  const isPartner = state.couple?.partner.id === user.id;
  fill(body(), 
    h('button', { class: 'btn ghost sm', style: 'align-self:flex-start', onclick: () => { dmWith = null; $('#panel-title').textContent = '💌 1:1 채팅'; renderDmList(); } }, '← 목록'),
    isPartner ? h('p', { class: 'muted' }, '💗 애인과 대화하면 호감도가 올라가요 (하루 최대 +20)') : null,
    log,
    h('form', { class: 'chat-input', style: 'padding:0;border:0', onsubmit: (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      rpc('cf_send_message', { p_to: user.id, p_body: text }).catch((err) => { toast(err.message); input.value = text; });
    } }, input, h('button', { class: 'btn primary sm' }, '전송')),
  );
  const msgs = await rpc('cf_dm_history', { p_other: user.id }).catch(() => []);
  if (dmWith?.id !== user.id) return;
  msgs.forEach(appendDm);
  input.focus();
}
function appendDm(m) {
  const log = $('#dm-log');
  if (!log) return;
  log.append(h('div', { class: `msg ${m.fromId === state.user.id ? 'mine' : ''}` }, m.body, h('time', {}, timeOf(m.createdAt))));
  scrollBottom(log);
}

// ── 게시판 ──
let boardQuery = { category: '', page: 1, q: '' };
async function loadBoard() {
  viewingPost = null;
  let data;
  try { data = await rpc('cf_list_posts', { p_category: boardQuery.category || null, p_page: boardQuery.page, p_q: boardQuery.q || null }); } catch (e) { toast(e.message); return; }
  if (panel !== 'board' || viewingPost) return;
  const search = h('input', { placeholder: '검색', value: boardQuery.q });
  fill(body(), 
    h('div', { class: 'board-tools' },
      h('form', { style: 'flex:1;display:flex;gap:6px', onsubmit: (e) => { e.preventDefault(); boardQuery = { ...boardQuery, q: search.value, page: 1 }; loadBoard(); } },
        search, h('button', { class: 'btn ghost sm' }, '🔍')),
      h('button', { class: 'btn primary sm', onclick: writePost }, '✏️ 글쓰기')),
    h('div', { class: 'cats' },
      ...[['', '전체'], ...Object.entries(CAT_NAMES)].map(([k, n]) =>
        h('button', { class: boardQuery.category === k ? 'on' : '', onclick: () => { boardQuery = { ...boardQuery, category: k, page: 1 }; loadBoard(); } }, n))),
    ...(data.items.length ? data.items.map((p) => h('div', { class: 'post', onclick: () => openPost(p.id) },
      h('div', { class: 't' }, h('span', { class: 'tag' }, CAT_NAMES[p.category] ?? p.category), p.title),
      h('div', { class: 'b' }, p.body),
      h('div', { class: 'm' }, h('span', {}, `${genderIcon(p.authorGender)} ${p.author ?? '알 수 없음'}`), h('span', {}, dateOf(p.createdAt)),
        h('span', {}, `❤️ ${p.likes}`), h('span', {}, `💬 ${p.comments}`))))
      : [h('p', { class: 'muted' }, '아직 글이 없어요. 첫 글을 남겨 보세요!')]),
    data.pages > 1 ? h('div', { class: 'pager' },
      h('button', { class: 'btn ghost sm', disabled: data.page <= 1, onclick: () => { boardQuery.page--; loadBoard(); } }, '이전'),
      h('span', { class: 'muted' }, `${data.page} / ${data.pages}`),
      h('button', { class: 'btn ghost sm', disabled: data.page >= data.pages, onclick: () => { boardQuery.page++; loadBoard(); } }, '다음')) : null,
  );
}

function writePost() {
  viewingPost = -1;
  const cat = h('select', {}, ...Object.entries(CAT_NAMES).map(([k, n]) => h('option', { value: k }, n)));
  const title = h('input', { placeholder: '제목', maxlength: 60 });
  const text = h('textarea', { placeholder: '내용을 입력하세요', maxlength: 3000 });
  fill(body(), 
    h('button', { class: 'btn ghost sm', style: 'align-self:flex-start', onclick: loadBoard }, '← 목록'),
    h('form', { style: 'display:grid;gap:8px', onsubmit: async (e) => {
      e.preventDefault();
      try {
        const p = await rpc('cf_create_post', { p_category: cat.value, p_title: title.value, p_body: text.value });
        toast('글을 올렸어요 ✏️');
        openPost(p.id);
      } catch (err) { toast(err.message); }
    } }, cat, title, text, h('button', { class: 'btn primary' }, '올리기')),
  );
  title.focus();
}

async function openPost(id, keepScroll = false) {
  viewingPost = id;
  let p;
  try { p = await rpc('cf_get_post', { p_id: id }); } catch (e) { toast(e.message); loadBoard(); return; }
  if (panel !== 'board' || viewingPost !== id) return;
  const scroll = body().scrollTop;
  const likeBtn = h('button', { class: 'btn ghost sm', onclick: async () => {
    try { const r = await rpc('cf_toggle_post_like', { p_id: id }); likeBtn.textContent = `${r.liked ? '❤️' : '🤍'} ${r.likes}`; } catch (e) { toast(e.message); }
  } }, `${p.likedByMe ? '❤️' : '🤍'} ${p.likes}`);
  const cInput = h('input', { placeholder: '댓글을 남겨 주세요', maxlength: 500 });
  const mine = p.authorId === state.user.id;
  fill(body(), 
    h('button', { class: 'btn ghost sm', style: 'align-self:flex-start', onclick: loadBoard }, '← 목록'),
    h('div', { class: 'post-view section' },
      h('span', { class: 'tag' }, CAT_NAMES[p.category] ?? p.category),
      h('h2', {}, p.title),
      h('p', { class: 'muted' }, `${genderIcon(p.authorGender)} ${p.author ?? '알 수 없음'} · ${dateOf(p.createdAt)} ${timeOf(p.createdAt)}`),
      h('div', { class: 'body' }, p.body),
      h('div', { class: 'btn-row', style: 'margin-top:12px' }, likeBtn,
        mine ? h('button', { class: 'btn danger sm', onclick: async () => {
          try { await rpc('cf_delete_post', { p_id: id }); toast('글을 삭제했어요'); loadBoard(); } catch (e) { toast(e.message); }
        } }, '삭제') : null)),
    h('div', { class: 'section' },
      h('h4', {}, `💬 댓글 ${p.commentList.length}`),
      h('div', { class: 'list' }, ...p.commentList.map((c) => h('div', { class: 'comment' },
        h('b', {}, `${genderIcon(c.authorGender)} ${c.author ?? '?'}`), ' ',
        h('span', { class: 'muted' }, timeOf(c.createdAt)),
        c.authorId === state.user.id ? h('button', { class: 'icon-btn sm', style: 'float:right', onclick: async () => {
          try { await rpc('cf_delete_comment', { p_id: c.id }); openPost(id, true); } catch (e) { toast(e.message); }
        } }, '✕') : null,
        h('p', {}, c.body)))),
      h('form', { class: 'inline-form', onsubmit: async (e) => {
        e.preventDefault();
        try { await rpc('cf_add_comment', { p_post: id, p_body: cInput.value }); openPost(id, true); }
        catch (err) { toast(err.message); }
      } }, cInput, h('button', { class: 'btn primary sm' }, '등록'))),
  );
  if (keepScroll) body().scrollTop = scroll;
}

// ───────────────────────── 시작 ─────────────────────────
async function logout() {
  await net?.disconnect().catch(() => {});
  await signOut().catch(() => {});
  location.reload();
}

// ───────────────────────── 모바일: 채팅창 접기/펼치기 ─────────────────────────
function openChat() { $('#chat-box').classList.remove('collapsed'); $('#chat-toggle').classList.add('on'); }
function closeChat() { $('#chat-box').classList.add('collapsed'); $('#chat-toggle').classList.remove('on'); }
$('#chat-toggle').addEventListener('click', () => ($('#chat-box').classList.contains('collapsed') ? openChat() : closeChat()));
if (isMobile) closeChat();

async function boot() {
  const session = await currentSession();
  $('#loading').classList.add('hidden');
  if (!session) { show('#auth-screen'); return; }
  try {
    const me = await rpc('cf_me');
    Object.assign(state, { user: me.user, character: me.character, couple: enrichCouple(me.couple), requests: me.requests });
  } catch (e) {
    console.error(e);
    await signOut().catch(() => {});
    show('#auth-screen');
    return;
  }
  if (!state.character) { openCreator(false); return; }
  await enterPlaza();
  const incoming = state.requests.find((r) => r.to.id === state.user.id);
  if (incoming) { $('#couple-dot').classList.remove('hidden'); showRequestModal(incoming); }
}

// 다른 탭에서 로그아웃하면 이 탭도 정리
supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT' && state.user) location.reload();
});

boot();
