// 실시간 통신 (Supabase Realtime)
//  - 광장: Presence(누가 접속해 있는지 + 위치) + Broadcast(이동/이모트/캐릭터 변경)
//  - DB 변경: 광장/1:1 채팅, 알림, 게시판 새 글/댓글 (RLS 로 보호되어 내 것만 수신)
import { supabase } from './api.js';

const toMsg = (r) => ({
  id: r.id, channel: r.channel, body: r.body, createdAt: r.created_at,
  fromId: r.from_id, toId: r.to_id, fromName: r.from_name, fromGender: r.from_gender,
});

export class Net {
  constructor(uid) {
    this.uid = uid;
    this.handlers = new Map();
    this.players = new Map(); // id → 최근 presence 데이터
    this.me = null;
    this.ready = false;
    this.lastTrack = 0;
    this.pendingTrack = null;
  }

  on(event, fn) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event).add(fn);
    return () => this.handlers.get(event)?.delete(fn);
  }
  fire(event, data) {
    this.handlers.get(event)?.forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } });
  }

  /** 광장 입장 */
  connect(profile) {
    const a = Math.random() * Math.PI * 2;
    const r = 14 + Math.random() * 8; // 분수 주변에서 시작
    this.me = { ...profile, x: Math.cos(a) * r, z: Math.sin(a) * r, ry: 0, moving: false, sit: false };

    // ── 광장 채널 ──
    const plaza = supabase.channel('cf-plaza', {
      config: { presence: { key: this.uid }, broadcast: { self: false, ack: false } },
    });
    plaza
      .on('presence', { event: 'sync' }, () => this.syncPresence())
      .on('broadcast', { event: 'move' }, ({ payload }) => {
        const p = this.players.get(payload.id);
        if (p) Object.assign(p, payload);
        this.fire('player:move', payload);
      })
      .on('broadcast', { event: 'emote' }, ({ payload }) => this.fire('emote', payload))
      .on('broadcast', { event: 'heart' }, ({ payload }) => this.fire('heart:taken', payload))
      .on('broadcast', { event: 'update' }, ({ payload }) => {
        if (this.players.has(payload.id)) this.players.set(payload.id, { ...this.players.get(payload.id), ...payload });
        this.fire('player:update', payload);
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await plaza.track(this.presencePayload());
          this.fire('status', 'online');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          this.fire('status', 'offline');
        }
      });
    this.plaza = plaza;

    // ── DB 변경 채널 ──
    const db = supabase.channel(`cf-db-${this.uid}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'cf_messages' }, ({ new: r }) => {
        if (r.channel === 'plaza') this.fire('chat:plaza', toMsg(r));
        else if (r.from_id === this.uid || r.to_id === this.uid) this.fire('chat:dm', toMsg(r));
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'cf_notifications', filter: `user_id=eq.${this.uid}` },
        ({ new: n }) => this.fire(n.kind, n.payload))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'cf_posts' },
        ({ new: p }) => this.fire('post:new', { id: p.id, title: p.title, author: p.author_name, authorId: p.user_id }))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'cf_comments' },
        ({ new: c }) => this.fire('post:comment', { postId: c.post_id }))
      .subscribe();
    this.db = db;
  }

  presencePayload() {
    const m = this.me;
    return {
      id: this.uid, nickname: m.nickname, gender: m.gender, skin: m.skin, hair_style: m.hair_style,
      hair_color: m.hair_color, top_color: m.top_color, bottom_color: m.bottom_color, accessory: m.accessory,
      bio: m.bio, partner: m.partner ?? null,
      x: Math.round(m.x * 100) / 100, z: Math.round(m.z * 100) / 100, ry: Math.round((m.ry || 0) * 100) / 100,
      sit: !!m.sit,
    };
  }

  syncPresence() {
    const state = this.plaza.presenceState();
    const seen = new Set();
    for (const [key, metas] of Object.entries(state)) {
      if (key === this.uid || !metas?.length) continue;
      const meta = metas[metas.length - 1];
      seen.add(key);
      if (!this.players.has(key)) {
        this.players.set(key, meta);
        if (this.ready) this.fire('player:join', meta);
      }
    }
    for (const id of [...this.players.keys()]) {
      if (!seen.has(id)) {
        this.players.delete(id);
        this.fire('player:leave', id);
      }
    }
    if (!this.ready) {
      this.ready = true;
      this.fire('init', { me: { ...this.me, id: this.uid }, players: [...this.players.values()] });
    }
  }

  /** 내 위치 전송 (게임 루프에서 최대 10Hz) */
  move(x, z, ry, moving, sit = false) {
    if (!this.plaza || !this.me) return;
    Object.assign(this.me, { x, z, ry, moving, sit });
    this.plaza.send({ type: 'broadcast', event: 'move', payload: { id: this.uid, x, z, ry, moving, sit } });
    // 새로 들어온 사람이 내 위치를 알 수 있도록 presence 도 가끔 갱신
    const now = Date.now();
    if (now - this.lastTrack > 3000) {
      this.lastTrack = now;
      this.plaza.track(this.presencePayload());
    }
  }

  /** 황금 하트를 주웠다고 모두에게 알림 (다른 사람 화면에서도 사라짐) */
  takeHeart(key) {
    this.plaza?.send({ type: 'broadcast', event: 'heart', payload: { key, by: this.uid } });
  }

  emote(type) {
    const payload = { id: this.uid, type };
    this.plaza?.send({ type: 'broadcast', event: 'emote', payload });
    this.fire('emote', payload);
  }

  /** 내 캐릭터/커플 정보가 바뀌었을 때 모두에게 알림 */
  updateMe(profile) {
    if (!this.me) return;
    Object.assign(this.me, profile);
    const payload = { ...this.presencePayload() };
    this.plaza?.send({ type: 'broadcast', event: 'update', payload });
    this.plaza?.track(payload);
    this.fire('player:update', payload);
  }

  async disconnect() {
    if (this.plaza) await supabase.removeChannel(this.plaza);
    if (this.db) await supabase.removeChannel(this.db);
    this.plaza = this.db = null;
  }
}
