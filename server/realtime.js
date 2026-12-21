// 실시간: 광장 위치 동기화, 광장/1:1 채팅, 이모트, 알림, 커플 호감도 자동 적립
import * as S from './services.js';

const PLAZA_RADIUS = 58;
const EMOTES = ['wave', 'heart', 'hug', 'dance', 'laugh'];
const TOGETHER_DIST = 8;
const HUG_DIST = 3.2;
const HUG_COOLDOWN = 5 * 60 * 1000;

export function attachRealtime(io, db, { tickMs = 60_000 } = {}) {
  /** userId → { sockets:Set, x, z, ry, moving } */
  const online = new Map();
  const hugCooldown = new Map(); // coupleId → timestamp
  const lastChat = new Map(); // userId → timestamp

  const room = (uid) => `u:${uid}`;

  function playerView(uid) {
    const p = S.publicProfile(db, uid);
    const st = online.get(uid);
    if (!p || !st) return null;
    return { ...p, x: st.x, z: st.z, ry: st.ry, moving: st.moving };
  }

  function sendCouple(uid, extra = {}) {
    io.to(room(uid)).emit('couple:update', { summary: S.coupleSummary(db, uid), ...extra });
  }

  io.use((socket, next) => {
    const user = S.userByToken(db, socket.handshake.auth?.token);
    if (!user) return next(new Error('unauthorized'));
    if (!S.getCharacter(db, user.id)) return next(new Error('no-character'));
    socket.data.uid = user.id;
    next();
  });

  io.on('connection', (socket) => {
    const uid = socket.data.uid;
    socket.join(room(uid));
    socket.join('plaza');

    let st = online.get(uid);
    const isNew = !st;
    if (!st) {
      const a = Math.random() * Math.PI * 2;
      const r = 14 + Math.random() * 8; // 분수 주변에서 시작
      st = { sockets: new Set(), x: Math.cos(a) * r, z: Math.sin(a) * r, ry: 0, moving: false };
      online.set(uid, st);
    }
    st.sockets.add(socket.id);

    socket.emit('init', {
      me: playerView(uid),
      players: [...online.keys()].filter((id) => id !== uid).map(playerView).filter(Boolean),
    });
    if (isNew) socket.to('plaza').emit('player:join', playerView(uid));

    socket.on('move', (m) => {
      if (!m || typeof m !== 'object') return;
      let x = Number(m.x), z = Number(m.z);
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      const d = Math.hypot(x, z);
      if (d > PLAZA_RADIUS) { x *= PLAZA_RADIUS / d; z *= PLAZA_RADIUS / d; }
      st.x = x; st.z = z;
      st.ry = Number.isFinite(Number(m.ry)) ? Number(m.ry) : st.ry;
      st.moving = !!m.moving;
      socket.to('plaza').volatile.emit('player:move', { id: uid, x, z, ry: st.ry, moving: st.moving });
    });

    const chatOk = () => {
      const now = Date.now();
      if (now - (lastChat.get(uid) || 0) < 400) return false;
      lastChat.set(uid, now);
      return true;
    };

    socket.on('chat:plaza', (body, ack) => {
      if (!chatOk()) return ack?.({ error: '너무 빨라요! 잠시 후 다시 보내 주세요.' });
      try {
        const msg = S.saveMessage(db, 'plaza', uid, body);
        io.to('plaza').emit('chat:plaza', msg);
        ack?.({ ok: true });
      } catch (e) { ack?.({ error: e.message }); }
    });

    socket.on('chat:dm', (data, ack) => {
      if (!chatOk()) return ack?.({ error: '너무 빨라요! 잠시 후 다시 보내 주세요.' });
      try {
        const to = Number(data?.to);
        if (!to || to === uid || !S.getCharacter(db, to)) throw new Error('받는 사람이 올바르지 않아요.');
        const msg = S.saveMessage(db, S.dmChannel(uid, to), uid, data.body);
        msg.toId = to;
        io.to(room(uid)).to(room(to)).emit('chat:dm', msg);
        // 커플끼리 대화하면 호감도 +1 (하루 한도)
        const c = S.getActiveCouple(db, uid);
        if (c && (c.user_a === to || c.user_b === to)) {
          const aff = S.chatAffection(db, c.id);
          if (aff !== null) for (const u of [uid, to]) sendCouple(u, { reason: 'chat', gained: S.GAINS.chat });
        }
        ack?.({ ok: true });
      } catch (e) { ack?.({ error: e.message }); }
    });

    socket.on('emote', (type) => {
      if (!EMOTES.includes(type)) return;
      io.to('plaza').emit('emote', { id: uid, type });
      if (type !== 'hug') return;
      const c = S.getActiveCouple(db, uid);
      if (!c) return;
      const pid = c.user_a === uid ? c.user_b : c.user_a;
      const ps = online.get(pid);
      if (!ps || Math.hypot(ps.x - st.x, ps.z - st.z) > HUG_DIST) return;
      const now = Date.now();
      if (now - (hugCooldown.get(c.id) || 0) < HUG_COOLDOWN) return;
      hugCooldown.set(c.id, now);
      S.addAffection(db, c.id, S.GAINS.hug);
      for (const u of [uid, pid]) sendCouple(u, { reason: 'hug', gained: S.GAINS.hug });
    });

    socket.on('disconnect', () => {
      st.sockets.delete(socket.id);
      if (st.sockets.size === 0) {
        online.delete(uid);
        io.to('plaza').emit('player:leave', uid);
      }
    });
  });

  // 광장에서 커플이 함께(가까이) 있으면 1분마다 호감도 +1
  const timer = setInterval(() => {
    const seen = new Set();
    for (const [uid, st] of online) {
      const c = S.getActiveCouple(db, uid);
      if (!c || seen.has(c.id)) continue;
      seen.add(c.id);
      const pid = c.user_a === uid ? c.user_b : c.user_a;
      const ps = online.get(pid);
      if (!ps || Math.hypot(ps.x - st.x, ps.z - st.z) > TOGETHER_DIST) continue;
      S.addAffection(db, c.id, S.GAINS.together);
      for (const u of [uid, pid]) sendCouple(u, { reason: 'together', gained: S.GAINS.together });
    }
  }, tickMs);
  timer.unref?.();

  return {
    online,
    notify(uid, event, payload) { io.to(room(uid)).emit(event, payload); },
    broadcast(event, payload) { io.emit(event, payload); },
    kick(uid) { io.in(room(uid)).disconnectSockets(true); },
    characterChanged(uid) {
      if (online.has(uid)) io.to('plaza').emit('player:update', playerView(uid));
    },
    coupleUpdated(uid, extra) {
      const c = S.getActiveCouple(db, uid);
      if (!c) return;
      sendCouple(c.user_a, extra);
      sendCouple(c.user_b, extra);
    },
    coupleChanged(a, b, formed) {
      for (const u of [a, b]) {
        sendCouple(u, { reason: formed ? 'formed' : 'ended' });
        if (online.has(u)) io.to('plaza').emit('player:update', playerView(u));
      }
      if (formed) {
        const na = S.getCharacter(db, a)?.nickname, nb = S.getCharacter(db, b)?.nickname;
        io.to('plaza').emit('announce', { text: `💘 ${na} ♥ ${nb} 커플 탄생! 모두 축하해 주세요!` });
      }
    },
    stop() { clearInterval(timer); },
  };
}
