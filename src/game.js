// 광장 속 플레이어들: 이동, 카메라, 이름표, 말풍선, 이모트
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { Avatar } from './avatar.js';

const SPEED = 6.5;
const EMOTE_ICON = { wave: '👋', heart: '💖', hug: '🤗', dance: '💃', laugh: '😆', firework: '🎆' };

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
  constructor(world, net, handlers = {}) {
    this.world = world;
    this.net = net;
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
    this.joy = { x: 0, y: 0, active: false }; // 모바일 가상 조이스틱
    this.seat = null; // 앉아 있는 벤치 자리
    this.pendingSeat = null; // 걸어가서 앉을 자리
    this.coupleFxT = 0;

    // 클릭 지점 표시
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.5, 24), new THREE.MeshBasicMaterial({ color: '#ff5d8f', transparent: true, opacity: 0.8 }));
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.visible = false;
    world.scene.add(this.marker);

    this.bindInput();
    this.bindJoystick();
    this.bindNet();
  }

  get myPartnerId() { return this.me?.data.partner?.id ?? null; }
  get myPos() { return this.me?.avatar.group.position ?? null; }

  // ───────── 실시간 ─────────
  bindNet() {
    const s = this.net;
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
      p.sit = !!m.sit;
    });
    s.on('player:update', (data) => {
      if (!data) return;
      const p = this.players.get(data.id);
      if (!p) return;
      if (p.isMe) data = { ...data, x: undefined, z: undefined, ry: undefined };
      const lookChanged = ['gender', 'skin', 'hair_style', 'hair_color', 'top_color', 'bottom_color', 'accessory']
        .some((k) => p.data[k] !== data[k]);
      p.data = { ...p.data, ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) };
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
    const p = { avatar, data, label, target: { x: data.x, z: data.z, ry: data.ry || 0 }, moving: !!data.moving, sit: !!data.sit, isMe };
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

  /** 내 정보(캐릭터/커플)가 바뀌었을 때 — 다른 사람들에게도 전파 */
  updateMe(data) {
    if (!this.me) return;
    const pos = this.me.avatar.group.position;
    this.net.updateMe({ ...data, x: pos.x, z: pos.z, ry: this.me.avatar.group.rotation.y });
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
    const pos = p.avatar.group.position;
    if (type === 'firework') this.world.spawnFirework(pos.x, pos.z);
    if (type === 'heart') for (let i = 0; i < 5; i++) setTimeout(() => this.world.spawnHeart(pos.x, 2.4, pos.z), i * 140);
    const el = document.createElement('div');
    el.className = 'emote-pop';
    el.textContent = EMOTE_ICON[type] ?? '✨';
    const obj = new CSS2DObject(el);
    obj.position.set(0, 2.9, 0);
    p.avatar.group.add(obj);
    setTimeout(() => { p.avatar.group.remove(obj); el.remove(); }, 1800);
  }

  emote(type) {
    this.net.emote(type);
    this.handlers.onEmote?.(type);
  }

  /** 애인과의 거리 (없으면 Infinity) */
  partnerDistance() {
    const partner = this.myPartnerId && this.players.get(this.myPartnerId);
    if (!partner || !this.me) return Infinity;
    return partner.avatar.group.position.distanceTo(this.me.avatar.group.position);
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
      const em = { 1: 'wave', 2: 'heart', 3: 'hug', 4: 'dance', 5: 'laugh', 6: 'firework' }[e.key];
      if (em) this.emote(em);
      if (e.key === 'Enter') this.handlers.onEnter?.();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => this.keys.clear());

    const el = this.world.renderer.domElement;
    let down = null;
    const touches = new Map(); // 두 손가락 핀치 줌
    let pinch = null;
    el.addEventListener('pointerdown', (e) => {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {
        const [a, b] = [...touches.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: this.cam.dist };
        down = null;
        return;
      }
      down = { x: e.clientX, y: e.clientY, yaw: this.cam.yaw, pitch: this.cam.pitch, moved: false, id: e.pointerId };
      el.setPointerCapture(e.pointerId);
    });
    const lift = (e) => { touches.delete(e.pointerId); if (touches.size < 2) pinch = null; };
    el.addEventListener('pointercancel', (e) => { lift(e); down = null; });
    el.addEventListener('pointermove', (e) => {
      if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && touches.size === 2) {
        const [a, b] = [...touches.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this.cam.dist = THREE.MathUtils.clamp(pinch.dist * (pinch.d / Math.max(20, d)), 5, 32);
        return;
      }
      if (!down || down.id !== e.pointerId) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (Math.hypot(dx, dy) > 6) down.moved = true;
      if (down.moved) {
        this.cam.yaw = down.yaw - dx * 0.006;
        this.cam.pitch = THREE.MathUtils.clamp(down.pitch + dy * 0.004, 0.12, 1.25);
      }
    });
    el.addEventListener('pointerup', (e) => {
      lift(e);
      if (down && down.id === e.pointerId && !down.moved) this.handleClick(e);
      if (down?.id === e.pointerId) down = null;
    });
    el.addEventListener('wheel', (e) => {
      this.cam.dist = THREE.MathUtils.clamp(this.cam.dist + e.deltaY * 0.01, 5, 32);
      e.preventDefault();
    }, { passive: false });
  }

  /** 모바일 가상 조이스틱 (#joystick 요소) */
  bindJoystick() {
    const base = document.getElementById('joystick');
    if (!base) return;
    const knob = base.querySelector('.knob');
    let id = null;
    const R = 46;
    const set = (e) => {
      const r = base.getBoundingClientRect();
      let dx = e.clientX - (r.left + r.width / 2);
      let dy = e.clientY - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy);
      if (d > R) { dx *= R / d; dy *= R / d; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.joy = { x: dx / R, y: dy / R, active: true };
      this.moveTarget = null;
      this.marker.visible = false;
    };
    const reset = () => {
      id = null;
      knob.style.transform = '';
      this.joy = { x: 0, y: 0, active: false };
    };
    base.addEventListener('pointerdown', (e) => { id = e.pointerId; base.setPointerCapture(id); set(e); e.preventDefault(); });
    base.addEventListener('pointermove', (e) => { if (e.pointerId === id) set(e); });
    base.addEventListener('pointerup', reset);
    base.addEventListener('pointercancel', reset);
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
    // 2) 벤치 클릭 → 걸어가서 앉기
    const bh = this.raycaster.intersectObjects(this.world.benchGroups, true)[0];
    if (bh) {
      let o = bh.object;
      while (o && o.userData.bench === undefined) o = o.parent;
      if (o) { this.sitOn(o.userData.bench); return; }
    }
    // 3) 바닥 클릭 → 그 곳으로 이동
    const grounds = [];
    this.world.scene.traverse((o) => { if (o.name === 'ground') grounds.push(o); });
    const g = this.raycaster.intersectObjects(grounds, false)[0];
    if (g) {
      this.moveTarget = g.point.clone().setY(0);
      this.marker.position.set(g.point.x, 0.05, g.point.z);
      this.marker.visible = true;
    }
  }

  // ───────── 벤치 ─────────
  seatTaken(seat) {
    for (const p of this.players.values()) {
      if (p.isMe || !p.sit) continue;
      if (Math.hypot(p.target.x - seat.x, p.target.z - seat.z) < 0.35) return true;
    }
    return false;
  }

  sitOn(benchIndex) {
    if (!this.me) return;
    const pos = this.me.avatar.group.position;
    const free = this.world.benchSeats
      .filter((s) => s.bench === benchIndex && !this.seatTaken(s))
      .sort((a, b) => Math.hypot(a.x - pos.x, a.z - pos.z) - Math.hypot(b.x - pos.x, b.z - pos.z));
    if (!free.length) { this.handlers.onToast?.('자리가 꽉 찼어요 🪑'); return; }
    const seat = free[0];
    const front = { x: seat.x + Math.sin(seat.ry) * 1.9, z: seat.z + Math.cos(seat.ry) * 1.9 };
    this.seat = null;
    if (Math.hypot(front.x - pos.x, front.z - pos.z) < 0.6) { this.seat = seat; return; }
    this.pendingSeat = seat;
    this.moveTarget = new THREE.Vector3(front.x, 0, front.z);
    this.marker.position.set(front.x, 0.05, front.z);
    this.marker.visible = true;
  }

  standUp() {
    if (!this.seat) return;
    const s = this.seat;
    const pos = this.me.avatar.group.position;
    pos.set(s.x + Math.sin(s.ry) * 1.9, 0, s.z + Math.cos(s.ry) * 1.9);
    this.seat = null;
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
    let speedK = 1;
    if (this.joy.active && Math.hypot(this.joy.x, this.joy.y) > 0.15) {
      ix = this.joy.x; iz = this.joy.y;
      speedK = Math.min(1, Math.hypot(ix, iz));
    }
    if ((ix || iz) && (this.seat || this.pendingSeat)) { this.pendingSeat = null; this.standUp(); }
    let dir = null;
    if (ix || iz) {
      const sin = Math.sin(this.cam.yaw), cos = Math.cos(this.cam.yaw);
      // 카메라가 바라보는 앞(-z) 기준으로 회전
      dir = new THREE.Vector3(ix * cos + iz * sin, 0, -ix * sin + iz * cos).normalize();
    } else if (this.moveTarget) {
      const d = this.moveTarget.clone().sub(pos).setY(0);
      if (d.length() < 0.25) {
        this.moveTarget = null; this.marker.visible = false;
        if (this.pendingSeat) {
          const ps = this.pendingSeat;
          this.pendingSeat = null;
          // 그새 누가 앉았으면 같은 벤치의 빈 자리로
          this.seat = !this.seatTaken(ps) ? ps
            : this.world.benchSeats.find((x) => x.bench === ps.bench && !this.seatTaken(x)) ?? null;
          if (!this.seat) this.handlers.onToast?.('자리가 꽉 찼어요 🪑');
        }
      }
      else dir = d.normalize();
    }
    const moving = !!dir;
    if (dir) {
      pos.addScaledVector(dir, SPEED * speedK * dt);
      const want = Math.atan2(dir.x, dir.z);
      let diff = want - me.avatar.group.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      me.avatar.group.rotation.y += diff * Math.min(1, dt * 12);
    }
    if (this.seat) {
      pos.set(this.seat.x, 0, this.seat.z);
      me.avatar.group.rotation.y = this.seat.ry;
    } else {
      this.world.resolveCollision(pos);
    }
    me.avatar.sitting = !!this.seat;
    me.avatar.update(dt, moving);
    me.moving = moving;
    this.marker.material.opacity = 0.5 + Math.sin(performance.now() / 150) * 0.3;

    // 서버로 위치 전송 (최대 10Hz, 변화 있을 때만)
    const now = performance.now();
    const state = `${pos.x.toFixed(2)},${pos.z.toFixed(2)},${me.avatar.group.rotation.y.toFixed(2)},${moving},${!!this.seat}`;
    if (now - this.lastSent > 100 && state !== this.lastSentState) {
      this.net.move(pos.x, pos.z, me.avatar.group.rotation.y, moving, !!this.seat);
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
      p.avatar.sitting = p.sit;
      p.avatar.update(dt, p.moving);
    }

    // 💕 커플이 가까이 있으면 하트가 몽글몽글 (나란히 앉으면 더 많이)
    this.coupleFxT -= dt;
    if (this.coupleFxT <= 0) {
      this.coupleFxT = 0.45;
      for (const p of this.players.values()) {
        const pid = p.data.partner?.id;
        if (!pid || p.data.id > pid) continue;
        const q = this.players.get(pid);
        if (!q) continue;
        const a = p.avatar.group.position, b = q.avatar.group.position;
        const d = a.distanceTo(b);
        const bothSit = p.avatar.sitting && q.avatar.sitting;
        if (d < 3 && (bothSit || Math.random() < 0.55)) {
          this.world.spawnHeart((a.x + b.x) / 2, bothSit ? 1.9 : 2.5, (a.z + b.z) / 2, Math.random() < 0.5 ? '#ff5d8f' : '#ff9ec0', bothSit ? 0.55 : 0.4);
        }
      }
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
