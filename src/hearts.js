// 💗 황금 하트 줍기: 20초마다 모두에게 같은 자리에 하트 5개가 생기고 40초간 머물러요.
// 먼저 주운 사람이 가져가고(다른 화면에서도 사라짐), 주우면 DB 에 기록돼요.
import { currentSlot, heartsOfSlot, todayKey } from './fun.js';

const PICK_DIST = 1.3;

export class HeartHunt {
  constructor(world, net, { onPick } = {}) {
    this.world = world;
    this.net = net;
    this.onPick = onPick;
    this.meshes = new Map(); // key → mesh
    this.taken = new Set(JSON.parse(localStorage.getItem(this.storeKey()) || '[]'));
    this.slot = null;
    this.busy = false;
    net.on('heart:taken', ({ key, by }) => {
      this.taken.add(key);
      const m = this.meshes.get(key);
      if (m) {
        this.world.spawnSparkle(m.position.x, m.position.y, m.position.z, '#ffd84d', 14);
        this.remove(key);
      }
      if (by !== net.uid) this.save();
    });
  }

  storeKey() { return `cf-hearts-${todayKey()}`; }
  save() {
    // 오늘 것만 남기기 (최근 200개)
    localStorage.setItem(this.storeKey(), JSON.stringify([...this.taken].slice(-200)));
  }

  remove(key) {
    const m = this.meshes.get(key);
    if (!m) return;
    this.world.scene.remove(m);
    this.meshes.delete(key);
  }

  /** 지금 보여야 할 하트 목록 갱신 */
  sync() {
    const slot = currentSlot();
    if (slot === this.slot) return;
    this.slot = slot;
    const isFree = (x, z) => this.world.isFree(x, z);
    const want = new Map();
    for (const s of [slot - 1, slot]) for (const h of heartsOfSlot(s, isFree)) want.set(h.key, h);
    for (const key of [...this.meshes.keys()]) if (!want.has(key)) this.remove(key);
    for (const [key, h] of want) {
      if (this.meshes.has(key) || this.taken.has(key)) continue;
      const m = this.world.makeGoldHeart();
      m.position.set(h.x, 1.1, h.z);
      m.userData.heart = h;
      m.userData.phase = Math.random() * 6;
      this.world.scene.add(m);
      this.meshes.set(key, m);
    }
  }

  update(dt, me) {
    this.sync();
    const t = performance.now() / 1000;
    for (const [key, m] of this.meshes) {
      m.rotation.y += dt * 2.2;
      m.position.y = 1.1 + Math.sin(t * 2.5 + m.userData.phase) * 0.18;
      if (!me || this.busy) continue;
      const dx = me.x - m.position.x, dz = me.z - m.position.z;
      if (dx * dx + dz * dz < PICK_DIST * PICK_DIST) this.pick(key, m);
    }
  }

  async pick(key, m) {
    this.busy = true;
    this.taken.add(key);
    this.save();
    const { x, y, z } = m.position;
    this.remove(key);
    this.world.spawnSparkle(x, y, z, '#ffd84d', 30);
    this.world.spawnHeart(x, y + 0.6, z, '#ffc93c', 0.6);
    this.net.takeHeart(key);
    try { await this.onPick?.(m.userData.heart); } finally { setTimeout(() => { this.busy = false; }, 1050); }
  }
}
