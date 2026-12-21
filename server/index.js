// 서버 진입점: Express(REST) + Socket.IO(실시간) + SQLite
import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import * as S from './services.js';
import { attachRealtime } from './realtime.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function createApp({ dbPath } = {}) {
  const db = openDb(dbPath);
  const app = express();
  const http = createServer(app);
  const io = new Server(http);
  const rt = attachRealtime(io, db);
  http.on('close', () => rt.stop());

  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));
  app.use(express.static(resolve(ROOT, 'public')));
  // three.js 를 번들러 없이 import map 으로 제공
  app.use('/vendor/three', express.static(resolve(ROOT, 'node_modules/three')));

  // ── 인증 미들웨어 ──
  const auth = (req, res, next) => {
    const token = (req.get('authorization') || '').replace(/^Bearer /, '');
    const user = S.userByToken(db, token);
    if (!user) return res.status(401).json({ error: '로그인이 필요해요.' });
    req.user = user;
    req.token = token;
    next();
  };
  const needChar = (req, res, next) => {
    if (!S.getCharacter(db, req.user.id)) return res.status(400).json({ error: '먼저 캐릭터를 만들어 주세요.' });
    next();
  };
  const h = (fn) => (req, res) => {
    try {
      const out = fn(req, res);
      res.json(out ?? { ok: true });
    } catch (e) {
      if (e instanceof S.AppError) return res.status(e.status).json({ error: e.message });
      console.error(e);
      res.status(500).json({ error: '서버 오류가 발생했어요.' });
    }
  };
  const id = (v) => Number.parseInt(v, 10) || 0;

  // ── 계정 ──
  app.post('/api/register', h((req) => S.register(db, req.body.username, req.body.password)));
  app.post('/api/login', h((req) => S.login(db, req.body.username, req.body.password)));
  app.post('/api/logout', auth, h((req) => { S.logout(db, req.token); rt.kick(req.user.id); }));
  app.get('/api/me', auth, h((req) => ({
    user: req.user,
    character: S.getCharacter(db, req.user.id),
    couple: S.coupleSummary(db, req.user.id),
    requests: S.pendingRequests(db, req.user.id),
    options: S.OPTIONS,
  })));

  // ── 캐릭터 ──
  app.put('/api/character', auth, h((req) => {
    const c = S.saveCharacter(db, req.user.id, req.body);
    rt.characterChanged(req.user.id);
    return c;
  }));
  app.get('/api/users/:id', auth, h((req) => {
    const p = S.publicProfile(db, id(req.params.id), req.user.id);
    if (!p) throw new S.AppError(404, '사용자를 찾을 수 없어요.');
    return p;
  }));
  app.post('/api/users/:id/like', auth, needChar, h((req) => {
    const r = S.toggleLike(db, req.user.id, id(req.params.id));
    if (r.liked) rt.notify(id(req.params.id), 'like', { from: S.publicProfile(db, req.user.id), mutual: r.mutual });
    return r;
  }));

  // ── 커플 ──
  app.post('/api/couple/requests', auth, needChar, h((req) => {
    const r = S.requestCouple(db, req.user.id, id(req.body.toId), req.body.message);
    rt.notify(r.to.id, 'couple:request', r);
    return r;
  }));
  app.post('/api/couple/requests/:id/respond', auth, h((req) => {
    const r = S.respondRequest(db, id(req.params.id), req.user.id, !!req.body.accept);
    rt.notify(r.request.from.id, 'couple:response', r);
    if (r.accepted) rt.coupleChanged(r.request.from.id, r.request.to.id, true);
    return r;
  }));
  app.delete('/api/couple/requests/:id', auth, h((req) => {
    const r = S.cancelRequest(db, id(req.params.id), req.user.id);
    rt.notify(r.to.id, 'couple:cancelled', r);
    return r;
  }));
  app.get('/api/couple', auth, h((req) => S.coupleSummary(db, req.user.id)));
  app.post('/api/couple/checkin', auth, h((req) => {
    const r = S.checkin(db, req.user.id);
    rt.coupleUpdated(req.user.id, { reason: 'checkin', gained: r.gained });
    return r;
  }));
  app.put('/api/couple/start', auth, h((req) => {
    const r = S.setStartDate(db, req.user.id, req.body.date);
    rt.coupleUpdated(req.user.id, { reason: 'start' });
    return r;
  }));
  app.post('/api/couple/events', auth, h((req) => {
    S.addEvent(db, req.user.id, req.body.title, req.body.date);
    rt.coupleUpdated(req.user.id, { reason: 'event' });
    return S.coupleSummary(db, req.user.id);
  }));
  app.delete('/api/couple/events/:id', auth, h((req) => {
    S.deleteEvent(db, req.user.id, id(req.params.id));
    rt.coupleUpdated(req.user.id, { reason: 'event' });
    return S.coupleSummary(db, req.user.id);
  }));
  app.delete('/api/couple', auth, h((req) => {
    const { partnerId } = S.breakUp(db, req.user.id);
    rt.notify(partnerId, 'couple:ended', { by: S.getCharacter(db, req.user.id)?.nickname });
    rt.coupleChanged(req.user.id, partnerId, false);
  }));

  // ── 게시판 ──
  app.get('/api/posts', auth, h((req) => S.listPosts(db, req.query)));
  app.get('/api/posts/:id', auth, h((req) => S.getPost(db, id(req.params.id), req.user.id)));
  app.post('/api/posts', auth, needChar, h((req) => {
    const pid = S.createPost(db, req.user.id, req.body);
    const post = S.getPost(db, pid, req.user.id);
    rt.broadcast('post:new', { id: pid, title: post.title, author: post.author });
    return post;
  }));
  app.delete('/api/posts/:id', auth, h((req) => { S.deletePost(db, req.user.id, id(req.params.id)); }));
  app.post('/api/posts/:id/like', auth, h((req) => S.togglePostLike(db, req.user.id, id(req.params.id))));
  app.post('/api/posts/:id/comments', auth, needChar, h((req) => {
    S.addComment(db, req.user.id, id(req.params.id), req.body.body);
    rt.broadcast('post:comment', { postId: id(req.params.id) });
    return S.getPost(db, id(req.params.id), req.user.id);
  }));
  app.delete('/api/comments/:id', auth, h((req) => { S.deleteComment(db, req.user.id, id(req.params.id)); }));

  // ── 채팅 기록 ──
  app.get('/api/chat/plaza', auth, h(() => S.history(db, 'plaza')));
  app.get('/api/chat/dm/:id', auth, h((req) => S.history(db, S.dmChannel(req.user.id, id(req.params.id)))));
  app.get('/api/chat/conversations', auth, h((req) => S.conversations(db, req.user.id)));

  app.use('/api', (req, res) => res.status(404).json({ error: '없는 API예요.' }));

  return { app, http, io, db };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT) || 3000;
  createApp().http.listen(port, () => console.log(`💕 Couples Forever → http://localhost:${port}`));
}
