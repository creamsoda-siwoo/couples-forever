// 광장 속 플레이어들: 이동, 카메라, 이름표, 말풍선, 이모트
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { Avatar } from './avatar.js';

const SPEED = 6.5;
const EMOTE_ICON = { wave: '👋', heart: '💖', hug: '🤗', dance: '💃', laugh: '😆' };

function makeLabel(p, isMe, partnerId) {
  const el = document.createElement('div');
  el.className = 'nametag';
  const wrap = new CSS2DObject(el);
  wrap.position.set(0, 2.45, 0);
  updateLabel(el, p, isMe, partnerId);
  return wrap;
}
function updateLabel(el, p, isMe, myPartnerId) {
  el.className = `nametag ${p.gender === 'M' ? 'm' : 'f'}${isMe ? ' me' : ''}${p.id === myPartnerId ? ' my-partner' : ''}`;
  el.textContent = '';
  const name = document.createElement('span');
  name.textContent = p.nickname;
  el.appendChild(name);
  if (p.partner) {
    const c = document.createElement('small');
    c.textContent = `💕 ${p.partner.nickname}`;
    el.appendChild(c);
  }
}

export class Game {
  constructor(world, socket, handlers = {}) {
    this.world = world;
    this.socket = socket;
    this.handlers = handlers;
    this.players = new Map(); // id → {avatar, data, label, target:{x,z,ry}, moving}
    this.me = null;
    this.keys = new Set();
    this.moveTarget = null;
    this.cam = { yaw: Math.PI, pitch: 0.42, dist: 14 };
    this.lastSent = 0;
    this.lastSentState = '';
    this.raycaster = new THREE.Raycaster();
    this.together = false;

    // 클릭 지점 표시
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.5, 24), new THREE.MeshBasicMaterial({ color: '#ff5d8f', transparent: true, opacity: 0.8 }));
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.visible = false;
    world.scene.add(this.marker);

    this.bindInput();
    this.bindSocket();
  }

  get myPartnerId() { return this.me?.data.partner?.id ?? null; }

  // ───────── 소켓 ─────────
  bindSocket() {
    const s = this.socket;
    s.on('init', ({ me, players }) => {
      for (const id of [...this.players.keys()]) this.removePlayer(id);
      this.me = this.addPlayer(me, true);
      this.cam.yaw = Math.atan2(me.x, me.z); // 분수를 바라보며 시작
      players.forEach((p) => this.addPlayer(p));
      this.handlers.onPlayers?.(this.playerList());
    });
    s.on('player:join', (p) => { this.addPlayer(p); this.handlers.onPlayers?.(this.playerList()); });
    s.on('player:leave', (id) => { this.removePlayer(id); this.handlers.onPlayers?.(this.playerList()); });
    s.on('player:move', (m) => {
      const p = this.players.get(m.id);
      if (!p || p === this.me) return;
      p.target = { x: m.x, z: m.z, ry: m.ry };
      p.moving = m.moving;
    });
    s.on('player:update', (data) => {
      if (!data) return;
      const p = this.players.get(data.id);
      if (!p) return;
      const lookChanged = ['gender', 'skin', 'hair_style', 'hair_color', 'top_color', 'bottom_color', 'accessory']
        .some((k) => p.data[k] !== data[k]);
      p.data = { ...p.data, ...data };
      if (lookChanged) p.avatar.build(data);
      this.refreshLabels();
      this.handlers.onPlayers?.(this.playerList());
    });
    s.on('emote', ({ id, type }) => this.showEmote(id, type));
  }

  playerList() {
    return [...this.players.values()].map((p) => p.data);
  }

  addPlayer(data, isMe = false) {
    if (this.players.has(data.id)) this.removePlayer(data.id);
    const avatar = new Avatar(data);
    avatar.group.position.set(data.x, 0, data.z);
    avatar.group.rotation.y = data.ry || 0;
    avatar.group.userData.playerId = data.id;
    const label = makeLabel(data, isMe, this.me?.data.partner?.id);
    avatar.group.add(label);
    this.world.scene.add(avatar.group);
    const p = { avatar, data, label, target: { x: data.x, z: data.z, ry: data.ry || 0 }, moving: !!data.moving, isMe };
    this.players.set(data.id, p);
    return p;
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    p.avatar.group.traverse((o) => { if (o.isCSS2DObject) o.element.remove(); });
    this.world.scene.remove(p.avatar.group);
    p.avatar.dispose();
    this.players.delete(id);
  }

  refreshLabels() {
    for (const p of this.players.values()) updateLabel(p.label.element, p.data, p.isMe, this.myPartnerId);
  }

  /** 내 정보(캐릭터/커플)가 바뀌었을 때 */
  updateMe(data) {
    if (!this.me) return;
    this.me.data = { ...this.me.data, ...data };
    this.me.avatar.build(this.me.data);
    this.refreshLabels();
  }

  // ───────── 말풍선 / 이모트 ─────────
  showBubble(id, text) {
    const p = this.players.get(id);
    if (!p) return;
    if (p.bubble) { p.avatar.group.remove(p.bubble); p.bubble.element.remove(); clearTimeout(p.bubbleTimer); }
    const el = document.createElement('div');
    el.className = 'bubble';
    el.textContent = text.length > 60 ? `${text.slice(0, 60)}…` : text;
    const obj = new CSS2DObject(el);
    obj.position.set(0, 3.05, 0);
    p.avatar.group.add(obj);
    p.bubble = obj;
    p.bubbleTimer = setTimeout(() => { p.avatar.group.remove(obj); el.remove(); if (p.bubble === obj) p.bubble = null; }, 5500);
  }

  showEmote(id, type) {
    const p = this.players.get(id);
    if (!p) return;
    p.avatar.playEmote(type);
    const el = document.createElement('div');
    el.className = 'emote-pop';
    el.textContent = EMOTE_ICON[type] ?? '✨';
    const obj = new CSS2DObject(el);
    obj.position.set(0, 2.9, 0);
    p.avatar.group.add(obj);
    setTimeout(() => { p.avatar.group.remove(obj); el.remove(); }, 1800);
  }

  emote(type) {
    this.socket.emit('emote', type);
  }

  /** 특정 플레이어에게 걸어가기 */
  walkTo(id) {
    const p = this.players.get(id);
    if (!p || !this.me) return;
    const me = this.me.avatar.group.position;
    const dx = me.x - p.target.x, dz = me.z - p.target.z;
    const d = Math.hypot(dx, dz) || 1;
    this.moveTarget = new THREE.Vector3(p.target.x + (dx / d) * 1.6, 0, p.target.z + (dz / d) * 1.6);
  }

  // ───────── 입력 ─────────
  bindInput() {
    const typing = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
    addEventListener('keydown', (e) => {
      if (typing()) return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        this.keys.add(k);
        this.moveTarget = null;
        e.preventDefault();
      }
      const em = { 1: 'wave', 2: 'heart', 3: 'hug', 4: 'dance', 5: 'laugh' }[e.key];
      if (em) this.emote(em);
      if (e.key === 'Enter') this.handlers.onEnter?.();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => this.keys.clear());

    const el = this.world.renderer.domElement;
    let down = null;
    el.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY, yaw: this.cam.yaw, pitch: this.cam.pitch, moved: false, id: e.pointerId };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!down || down.id !== e.pointerId) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (Math.hypot(dx, dy) > 6) down.moved = true;
      if (down.moved) {
        this.cam.yaw = down.yaw - dx * 0.006;
        this.cam.pitch = THREE.MathUtils.clamp(down.pitch + dy * 0.004, 0.12, 1.25);
      }
    });
    el.addEventListener('pointerup', (e) => {
      if (down && !down.moved) this.handleClick(e);
      down = null;
    });
    el.addEventListener('wheel', (e) => {
      this.cam.dist = THREE.MathUtils.clamp(this.cam.dist + e.deltaY * 0.01, 5, 32);
      e.preventDefault();
    }, { passive: false });
  }

  handleClick(e) {
    const rect = this.world.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.world.camera);
    // 1) 다른 플레이어를 클릭했는지
    const groups = [...this.players.values()].filter((p) => !p.isMe).map((p) => p.avatar.group);
    const hit = this.raycaster.intersectObjects(groups, true)[0];
    if (hit) {
      let o = hit.object;
      while (o && o.userData.playerId === undefined) o = o.parent;
      if (o) { this.handlers.onPlayerClick?.(o.userData.playerId); return; }
    }
    // 2) 바닥 클릭 → 그 곳으로 이동
    const grounds = [];
    this.world.scene.traverse((o) => { if (o.name === 'ground') grounds.push(o); });
    const g = this.raycaster.intersectObjects(grounds, false)[0];
    if (g) {
      this.moveTarget = g.point.clone().setY(0);
      this.marker.position.set(g.point.x, 0.05, g.point.z);
      this.marker.visible = true;
    }
  }

  // ───────── 매 프레임 ─────────
  update(dt) {
    if (!this.me) return;
    const me = this.me;
    const pos = me.avatar.group.position;

    // 카메라 기준 방향으로 이동
    let ix = 0, iz = 0;
    if (this.keys.has('w') || this.keys.has('arrowup')) iz -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) iz += 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) ix -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) ix += 1;
    let dir = null;
    if (ix || iz) {
      const sin = Math.sin(this.cam.yaw), cos = Math.cos(this.cam.yaw);
      // 카메라가 바라보는 앞(-z) 기준으로 회전
      dir = new THREE.Vector3(ix * cos + iz * sin, 0, -ix * sin + iz * cos).normalize();
    } else if (this.moveTarget) {
      const d = this.moveTarget.clone().sub(pos).setY(0);
      if (d.length() < 0.25) { this.moveTarget = null; this.marker.visible = false; }
      else dir = d.normalize();
    }
    const moving = !!dir;
    if (dir) {
      pos.addScaledVector(dir, SPEED * dt);
      const want = Math.atan2(dir.x, dir.z);
      let diff = want - me.avatar.group.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      me.avatar.group.rotation.y += diff * Math.min(1, dt * 12);
    }
    this.world.resolveCollision(pos);
    me.avatar.update(dt, moving);
    me.moving = moving;
    this.marker.material.opacity = 0.5 + Math.sin(performance.now() / 150) * 0.3;

    // 서버로 위치 전송 (최대 10Hz, 변화 있을 때만)
    const now = performance.now();
    const state = `${pos.x.toFixed(2)},${pos.z.toFixed(2)},${me.avatar.group.rotation.y.toFixed(2)},${moving}`;
    if (now - this.lastSent > 100 && state !== this.lastSentState) {
      this.socket.volatile.emit('move', { x: pos.x, z: pos.z, ry: me.avatar.group.rotation.y, moving });
      this.lastSent = now;
      this.lastSentState = state;
    }

    // 다른 플레이어 보간
    for (const p of this.players.values()) {
      if (p.isMe) continue;
      const g = p.avatar.group;
      const k = Math.min(1, dt * 10);
      g.position.x += (p.target.x - g.position.x) * k;
      g.position.z += (p.target.z - g.position.z) * k;
      let diff = p.target.ry - g.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      g.rotation.y += diff * k;
      p.avatar.update(dt, p.moving);
    }

    // 애인과 가까이 있는지
    const partner = this.myPartnerId && this.players.get(this.myPartnerId);
    const together = !!partner && partner.avatar.group.position.distanceTo(pos) < 8;
    if (together !== this.together) { this.together = together; this.handlers.onTogether?.(together); }

    // 3인칭 카메라
    const c = this.cam;
    const target = new THREE.Vector3(pos.x, 1.6, pos.z);
    const off = new THREE.Vector3(Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), Math.cos(c.yaw) * Math.cos(c.pitch)).multiplyScalar(c.dist);
    const want = target.clone().add(off);
    this.world.camera.position.lerp(want, Math.min(1, dt * 8));
    this.world.camera.lookAt(target);
  }
}
