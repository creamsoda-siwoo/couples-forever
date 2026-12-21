// 비즈니스 로직 (DB 접근은 모두 여기서) — 라우트/소켓에서 공통으로 사용
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { tx } from './db.js';

export const TZ = process.env.TZ_SITE || 'Asia/Seoul';

export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, msg) => { throw new AppError(status, msg); };

// ───────────────────────── 날짜 유틸 ─────────────────────────
export function todayStr(now = new Date(), tz = TZ) {
  // en-CA 로케일은 YYYY-MM-DD 형식
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
const DAY = 86400000;
const toUTC = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / DAY);
export const addDays = (s, n) => new Date(toUTC(s) + n * DAY).toISOString().slice(0, 10);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toUTC(s))
  && new Date(toUTC(s)).toISOString().slice(0, 10) === s;

/** 사귄 날을 1일로 세는 한국식 D+N */
export const dDay = (startedOn, today) => daysBetween(startedOn, today) + 1;

// ───────────────────────── 입력 검증 ─────────────────────────
const str = (v, name, min, max) => {
  if (typeof v !== 'string') fail(400, `${name}을(를) 입력해 주세요.`);
  const t = v.trim();
  if (t.length < min) fail(400, `${name}은(는) ${min}자 이상이어야 해요.`);
  if (t.length > max) fail(400, `${name}은(는) ${max}자 이하여야 해요.`);
  return t;
};
const COLOR = /^#[0-9a-fA-F]{6}$/;
const HAIR_STYLES = ['short', 'long', 'bob', 'twin', 'bun', 'spiky'];
const ACCESSORIES = ['none', 'cap', 'ribbon', 'glasses', 'beanie', 'flower', 'crown'];
const CATEGORIES = ['free', 'love', 'date', 'question'];
export const OPTIONS = { HAIR_STYLES, ACCESSORIES, CATEGORIES };

// ───────────────────────── 계정 ─────────────────────────
const hash = (pw, salt) => scryptSync(pw, salt, 64).toString('hex');

export function register(db, username, password) {
  username = str(username, '아이디', 3, 20);
  if (!/^[a-zA-Z0-9_]+$/.test(username)) fail(400, '아이디는 영문, 숫자, _ 만 쓸 수 있어요.');
  password = str(password, '비밀번호', 6, 72);
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) fail(409, '이미 사용 중인 아이디예요.');
  const salt = randomBytes(16).toString('hex');
  const { lastInsertRowid } = db.prepare('INSERT INTO users (username, pass_hash, salt) VALUES (?,?,?)')
    .run(username, hash(password, salt), salt);
  return createSession(db, Number(lastInsertRowid));
}

export function login(db, username, password) {
  if (typeof username !== 'string' || typeof password !== 'string') fail(400, '아이디와 비밀번호를 입력해 주세요.');
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim());
  if (!u) fail(401, '아이디 또는 비밀번호가 올바르지 않아요.');
  const a = Buffer.from(hash(password, u.salt), 'hex');
  const b = Buffer.from(u.pass_hash, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) fail(401, '아이디 또는 비밀번호가 올바르지 않아요.');
  return createSession(db, u.id);
}

function createSession(db, userId) {
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id) VALUES (?,?)').run(token, userId);
  return { token, userId };
}

export function logout(db, token) {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function userByToken(db, token) {
  if (typeof token !== 'string' || token.length !== 64) return null;
  return db.prepare(`SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`).get(token) ?? null;
}

// ───────────────────────── 캐릭터 ─────────────────────────
export function saveCharacter(db, userId, c = {}) {
  const nickname = str(c.nickname, '닉네임', 2, 12);
  if (!['M', 'F'].includes(c.gender)) fail(400, '성별을 선택해 주세요.');
  for (const k of ['skin', 'hair_color', 'top_color', 'bottom_color']) {
    if (!COLOR.test(c[k] ?? '')) fail(400, '색상 값이 올바르지 않아요.');
  }
  if (!HAIR_STYLES.includes(c.hair_style)) fail(400, '헤어스타일이 올바르지 않아요.');
  const accessory = ACCESSORIES.includes(c.accessory) ? c.accessory : 'none';
  const bio = typeof c.bio === 'string' ? c.bio.trim().slice(0, 80) : '';

  const taken = db.prepare('SELECT user_id FROM characters WHERE nickname = ? AND user_id != ?').get(nickname, userId);
  if (taken) fail(409, '이미 사용 중인 닉네임이에요.');

  const existing = getCharacter(db, userId);
  if (existing && existing.gender !== c.gender && getActiveCouple(db, userId)) {
    fail(400, '커플인 상태에서는 성별을 바꿀 수 없어요.');
  }

  db.prepare(`
    INSERT INTO characters (user_id, nickname, gender, skin, hair_style, hair_color, top_color, bottom_color, accessory, bio, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?, datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET
      nickname=excluded.nickname, gender=excluded.gender, skin=excluded.skin, hair_style=excluded.hair_style,
      hair_color=excluded.hair_color, top_color=excluded.top_color, bottom_color=excluded.bottom_color,
      accessory=excluded.accessory, bio=excluded.bio, updated_at=excluded.updated_at
  `).run(userId, nickname, c.gender, c.skin, c.hair_style, c.hair_color, c.top_color, c.bottom_color, accessory, bio);
  return getCharacter(db, userId);
}

export function getCharacter(db, userId) {
  return db.prepare('SELECT * FROM characters WHERE user_id = ?').get(userId) ?? null;
}

/** 다른 사람에게 보여 줄 프로필 */
export function publicProfile(db, userId, viewerId = null) {
  const c = getCharacter(db, userId);
  if (!c) return null;
  const couple = getActiveCouple(db, userId);
  let partner = null;
  if (couple) {
    const pid = couple.user_a === userId ? couple.user_b : couple.user_a;
    partner = { id: pid, nickname: getCharacter(db, pid)?.nickname ?? '?' };
  }
  const likes = db.prepare('SELECT COUNT(*) n FROM likes WHERE to_id = ?').get(userId).n;
  const likedByMe = viewerId ? !!db.prepare('SELECT 1 FROM likes WHERE from_id=? AND to_id=?').get(viewerId, userId) : false;
  const likesMe = viewerId ? !!db.prepare('SELECT 1 FROM likes WHERE from_id=? AND to_id=?').get(userId, viewerId) : false;
  const { user_id, updated_at, ...look } = c;
  return { id: userId, ...look, partner, likes, likedByMe, likesMe };
}

// ───────────────────────── 호감(좋아요) ─────────────────────────
export function toggleLike(db, fromId, toId) {
  if (fromId === toId) fail(400, '자기 자신에게는 호감을 보낼 수 없어요.');
  if (!getCharacter(db, toId)) fail(404, '존재하지 않는 사용자예요.');
  const has = db.prepare('SELECT 1 FROM likes WHERE from_id=? AND to_id=?').get(fromId, toId);
  if (has) db.prepare('DELETE FROM likes WHERE from_id=? AND to_id=?').run(fromId, toId);
  else db.prepare('INSERT INTO likes (from_id, to_id) VALUES (?,?)').run(fromId, toId);
  const mutual = !has && !!db.prepare('SELECT 1 FROM likes WHERE from_id=? AND to_id=?').get(toId, fromId);
  return { liked: !has, mutual };
}

// ───────────────────────── 커플 신청/승인 ─────────────────────────
export function getActiveCouple(db, userId) {
  return db.prepare('SELECT * FROM couples WHERE active = 1 AND (user_a = ? OR user_b = ?)').get(userId, userId) ?? null;
}

function assertCanCouple(db, fromId, toId) {
  if (fromId === toId) fail(400, '자기 자신에게는 신청할 수 없어요.');
  const a = getCharacter(db, fromId);
  const b = getCharacter(db, toId);
  if (!a || !b) fail(400, '캐릭터가 있어야 커플이 될 수 있어요.');
  if (a.gender === b.gender) fail(400, '커플 신청은 이성에게만 할 수 있어요.');
  if (getActiveCouple(db, fromId)) fail(400, '이미 커플이에요.');
  if (getActiveCouple(db, toId)) fail(400, '상대방은 이미 커플이에요.');
  return { a, b };
}

export function requestCouple(db, fromId, toId, message = '') {
  assertCanCouple(db, fromId, toId);
  const dup = db.prepare(`SELECT id FROM couple_requests WHERE status='pending'
    AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?))`).get(fromId, toId, toId, fromId);
  if (dup) fail(409, '이미 진행 중인 커플 신청이 있어요.');
  const msg = typeof message === 'string' ? message.trim().slice(0, 100) : '';
  const { lastInsertRowid } = db.prepare('INSERT INTO couple_requests (from_id, to_id, message) VALUES (?,?,?)')
    .run(fromId, toId, msg);
  return requestView(db, Number(lastInsertRowid));
}

export function requestView(db, id) {
  const r = db.prepare('SELECT * FROM couple_requests WHERE id = ?').get(id);
  if (!r) return null;
  return {
    id: r.id, status: r.status, message: r.message, createdAt: r.created_at,
    from: { id: r.from_id, nickname: getCharacter(db, r.from_id)?.nickname },
    to: { id: r.to_id, nickname: getCharacter(db, r.to_id)?.nickname },
  };
}

export function pendingRequests(db, userId) {
  const rows = db.prepare(`SELECT id FROM couple_requests WHERE status='pending' AND (to_id=? OR from_id=?) ORDER BY id DESC`)
    .all(userId, userId);
  return rows.map((r) => requestView(db, r.id));
}

export function respondRequest(db, requestId, userId, accept, now = new Date()) {
  return tx(db, () => {
    const r = db.prepare('SELECT * FROM couple_requests WHERE id = ?').get(requestId);
    if (!r || r.to_id !== userId) fail(404, '커플 신청을 찾을 수 없어요.');
    if (r.status !== 'pending') fail(409, '이미 처리된 신청이에요.');
    if (!accept) {
      db.prepare("UPDATE couple_requests SET status='declined' WHERE id=?").run(requestId);
      return { accepted: false, request: requestView(db, requestId) };
    }
    assertCanCouple(db, r.from_id, r.to_id); // 그 사이 상황이 바뀌었을 수 있음
    db.prepare("UPDATE couple_requests SET status='accepted' WHERE id=?").run(requestId);
    // 두 사람과 관련된 다른 대기 신청은 모두 취소
    db.prepare(`UPDATE couple_requests SET status='cancelled' WHERE status='pending'
      AND (from_id IN (?,?) OR to_id IN (?,?))`).run(r.from_id, r.to_id, r.from_id, r.to_id);
    const { lastInsertRowid } = db.prepare('INSERT INTO couples (user_a, user_b, started_on) VALUES (?,?,?)')
      .run(r.from_id, r.to_id, todayStr(now));
    return { accepted: true, request: requestView(db, requestId), coupleId: Number(lastInsertRowid) };
  });
}

export function cancelRequest(db, requestId, userId) {
  const r = db.prepare('SELECT * FROM couple_requests WHERE id = ?').get(requestId);
  if (!r || r.from_id !== userId || r.status !== 'pending') fail(404, '취소할 신청이 없어요.');
  db.prepare("UPDATE couple_requests SET status='cancelled' WHERE id=?").run(requestId);
  return requestView(db, requestId);
}

// ───────────────────────── 커플 정보 / 호감도 / 디데이 ─────────────────────────
export const LEVELS = [
  { min: 0, name: '썸 타는 중', emoji: '🌱' },
  { min: 50, name: '설레는 사이', emoji: '💓' },
  { min: 150, name: '알콩달콩 연인', emoji: '💕' },
  { min: 350, name: '깊은 사랑', emoji: '💞' },
  { min: 700, name: '운명의 짝', emoji: '💍' },
  { min: 1200, name: '영원한 우리', emoji: '👑' },
];

export function levelOf(affection) {
  let idx = 0;
  LEVELS.forEach((l, i) => { if (affection >= l.min) idx = i; });
  const cur = LEVELS[idx];
  const next = LEVELS[idx + 1] ?? null;
  const progress = next ? (affection - cur.min) / (next.min - cur.min) : 1;
  return { level: idx + 1, ...cur, next: next ? { name: next.name, min: next.min } : null, progress };
}

/** 다가오는 기념일 (100일 단위 + 매년 기념일) */
export function upcomingAnniversaries(startedOn, today, count = 4) {
  const out = [];
  const d = dDay(startedOn, today);
  for (let n = Math.max(100, Math.ceil(d / 100) * 100); out.length < 12 && n <= d + 3650; n += 100) {
    out.push({ title: `${n}일`, date: addDays(startedOn, n - 1) });
  }
  const [sy, sm, sd] = startedOn.split('-').map(Number);
  for (let y = 1; y <= 10; y++) {
    // 2/29 시작이면 평년엔 3/1로
    const yy = sy + y;
    const leapFix = sm === 2 && sd === 29 && !(yy % 4 === 0 && (yy % 100 !== 0 || yy % 400 === 0));
    const date = leapFix ? `${yy}-03-01` : `${yy}-${String(sm).padStart(2, '0')}-${String(sd).padStart(2, '0')}`;
    out.push({ title: `${y}주년`, date });
  }
  return out
    .filter((a) => daysBetween(today, a.date) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, count)
    .map((a) => ({ ...a, dLeft: daysBetween(today, a.date) }));
}

export function coupleSummary(db, userId, now = new Date()) {
  const c = getActiveCouple(db, userId);
  if (!c) return null;
  const today = todayStr(now);
  const isA = c.user_a === userId;
  const partnerId = isA ? c.user_b : c.user_a;
  const events = db.prepare('SELECT id, title, date FROM couple_events WHERE couple_id=? ORDER BY date').all(c.id)
    .map((e) => ({ ...e, dLeft: daysBetween(today, e.date) }));
  return {
    id: c.id,
    me: { id: userId, nickname: getCharacter(db, userId)?.nickname },
    partner: publicProfile(db, partnerId, userId),
    startedOn: c.started_on,
    dday: dDay(c.started_on, today),
    affection: c.affection,
    level: levelOf(c.affection),
    checkedInToday: (isA ? c.checkin_a : c.checkin_b) === today,
    partnerCheckedInToday: (isA ? c.checkin_b : c.checkin_a) === today,
    anniversaries: upcomingAnniversaries(c.started_on, today),
    events,
    today,
  };
}

export function addAffection(db, coupleId, amount) {
  db.prepare('UPDATE couples SET affection = MAX(0, affection + ?) WHERE id = ? AND active = 1').run(amount, coupleId);
  return db.prepare('SELECT affection FROM couples WHERE id = ?').get(coupleId)?.affection ?? 0;
}

export const GAINS = { checkin: 5, bothCheckinBonus: 5, chat: 1, chatDailyCap: 20, together: 1, hug: 3 };

export function checkin(db, userId, now = new Date()) {
  return tx(db, () => {
    const c = getActiveCouple(db, userId);
    if (!c) fail(400, '커플만 출석할 수 있어요.');
    const today = todayStr(now);
    const col = c.user_a === userId ? 'checkin_a' : 'checkin_b';
    const other = c.user_a === userId ? 'checkin_b' : 'checkin_a';
    if (c[col] === today) fail(409, '오늘은 이미 출석했어요.');
    db.prepare(`UPDATE couples SET ${col} = ? WHERE id = ?`).run(today, c.id);
    let gained = GAINS.checkin;
    if (c[other] === today) gained += GAINS.bothCheckinBonus;
    const affection = addAffection(db, c.id, gained);
    return { gained, affection, bothToday: c[other] === today };
  });
}

/** 커플끼리 1:1 채팅 시 호감도 (하루 한도) */
export function chatAffection(db, coupleId, now = new Date()) {
  const c = db.prepare('SELECT * FROM couples WHERE id=? AND active=1').get(coupleId);
  if (!c) return null;
  const today = todayStr(now);
  const count = c.chat_gain_day === today ? c.chat_gain_count : 0;
  if (count >= GAINS.chatDailyCap) return null;
  db.prepare('UPDATE couples SET chat_gain_day=?, chat_gain_count=? WHERE id=?').run(today, count + 1, coupleId);
  return addAffection(db, coupleId, GAINS.chat);
}

export function setStartDate(db, userId, date, now = new Date()) {
  const c = getActiveCouple(db, userId);
  if (!c) fail(400, '커플이 아니에요.');
  if (!isDate(date)) fail(400, '날짜 형식이 올바르지 않아요.');
  if (daysBetween(date, todayStr(now)) < 0) fail(400, '미래 날짜로는 설정할 수 없어요.');
  db.prepare('UPDATE couples SET started_on=? WHERE id=?').run(date, c.id);
  return coupleSummary(db, userId, now);
}

export function addEvent(db, userId, title, date) {
  const c = getActiveCouple(db, userId);
  if (!c) fail(400, '커플이 아니에요.');
  title = str(title, '일정 이름', 1, 30);
  if (!isDate(date)) fail(400, '날짜 형식이 올바르지 않아요.');
  const n = db.prepare('SELECT COUNT(*) n FROM couple_events WHERE couple_id=?').get(c.id).n;
  if (n >= 30) fail(400, '디데이는 최대 30개까지 등록할 수 있어요.');
  db.prepare('INSERT INTO couple_events (couple_id, title, date, created_by) VALUES (?,?,?,?)').run(c.id, title, date, userId);
  return c.id;
}

export function deleteEvent(db, userId, eventId) {
  const c = getActiveCouple(db, userId);
  if (!c) fail(400, '커플이 아니에요.');
  const r = db.prepare('DELETE FROM couple_events WHERE id=? AND couple_id=?').run(eventId, c.id);
  if (!r.changes) fail(404, '일정을 찾을 수 없어요.');
  return c.id;
}

export function breakUp(db, userId) {
  const c = getActiveCouple(db, userId);
  if (!c) fail(400, '커플이 아니에요.');
  db.prepare("UPDATE couples SET active=0, ended_at=datetime('now') WHERE id=?").run(c.id);
  return { partnerId: c.user_a === userId ? c.user_b : c.user_a };
}

// ───────────────────────── 게시판 ─────────────────────────
const postRow = `
  SELECT p.id, p.category, p.title, p.body, p.created_at AS createdAt, p.user_id AS authorId,
         ch.nickname AS author, ch.gender AS authorGender,
         (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS likes,
         (SELECT COUNT(*) FROM comments m WHERE m.post_id = p.id) AS comments
  FROM posts p LEFT JOIN characters ch ON ch.user_id = p.user_id`;

export function listPosts(db, { category, page = 1, q } = {}) {
  const size = 15;
  const where = [];
  const args = [];
  if (CATEGORIES.includes(category)) { where.push('p.category = ?'); args.push(category); }
  if (typeof q === 'string' && q.trim()) { where.push('(p.title LIKE ? OR p.body LIKE ?)'); args.push(`%${q.trim()}%`, `%${q.trim()}%`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) n FROM posts p ${w}`).get(...args).n;
  const p = Math.max(1, Number(page) || 1);
  const items = db.prepare(`${postRow} ${w} ORDER BY p.id DESC LIMIT ? OFFSET ?`).all(...args, size, (p - 1) * size)
    .map((r) => ({ ...r, body: r.body.slice(0, 120) }));
  return { items, page: p, pages: Math.max(1, Math.ceil(total / size)), total };
}

export function getPost(db, id, viewerId) {
  const post = db.prepare(`${postRow} WHERE p.id = ?`).get(id);
  if (!post) fail(404, '글을 찾을 수 없어요.');
  post.likedByMe = !!db.prepare('SELECT 1 FROM post_likes WHERE post_id=? AND user_id=?').get(id, viewerId);
  post.commentList = db.prepare(`
    SELECT c.id, c.body, c.created_at AS createdAt, c.user_id AS authorId, ch.nickname AS author, ch.gender AS authorGender
    FROM comments c LEFT JOIN characters ch ON ch.user_id = c.user_id WHERE c.post_id = ? ORDER BY c.id`).all(id);
  return post;
}

export function createPost(db, userId, { title, body, category }) {
  title = str(title, '제목', 1, 60);
  body = str(body, '내용', 1, 3000);
  const cat = CATEGORIES.includes(category) ? category : 'free';
  const { lastInsertRowid } = db.prepare('INSERT INTO posts (user_id, category, title, body) VALUES (?,?,?,?)')
    .run(userId, cat, title, body);
  return Number(lastInsertRowid);
}

export function deletePost(db, userId, id) {
  const r = db.prepare('DELETE FROM posts WHERE id=? AND user_id=?').run(id, userId);
  if (!r.changes) fail(404, '삭제할 수 있는 글이 아니에요.');
}

export function togglePostLike(db, userId, id) {
  if (!db.prepare('SELECT 1 FROM posts WHERE id=?').get(id)) fail(404, '글을 찾을 수 없어요.');
  const has = db.prepare('SELECT 1 FROM post_likes WHERE post_id=? AND user_id=?').get(id, userId);
  if (has) db.prepare('DELETE FROM post_likes WHERE post_id=? AND user_id=?').run(id, userId);
  else db.prepare('INSERT INTO post_likes (post_id, user_id) VALUES (?,?)').run(id, userId);
  return { liked: !has, likes: db.prepare('SELECT COUNT(*) n FROM post_likes WHERE post_id=?').get(id).n };
}

export function addComment(db, userId, postId, body) {
  body = str(body, '댓글', 1, 500);
  if (!db.prepare('SELECT 1 FROM posts WHERE id=?').get(postId)) fail(404, '글을 찾을 수 없어요.');
  db.prepare('INSERT INTO comments (post_id, user_id, body) VALUES (?,?,?)').run(postId, userId, body);
}

export function deleteComment(db, userId, commentId) {
  const r = db.prepare('DELETE FROM comments WHERE id=? AND user_id=?').run(commentId, userId);
  if (!r.changes) fail(404, '삭제할 수 있는 댓글이 아니에요.');
}

// ───────────────────────── 채팅 ─────────────────────────
export const dmChannel = (a, b) => `dm:${Math.min(a, b)}:${Math.max(a, b)}`;

export function saveMessage(db, channel, fromId, body) {
  body = str(body, '메시지', 1, 300);
  const { lastInsertRowid } = db.prepare('INSERT INTO messages (channel, from_id, body) VALUES (?,?,?)').run(channel, fromId, body);
  return messageView(db, Number(lastInsertRowid));
}

function messageView(db, id) {
  return db.prepare(`SELECT m.id, m.channel, m.body, m.created_at AS createdAt, m.from_id AS fromId,
    ch.nickname AS fromName, ch.gender AS fromGender
    FROM messages m LEFT JOIN characters ch ON ch.user_id = m.from_id WHERE m.id = ?`).get(id);
}

export function history(db, channel, limit = 50) {
  return db.prepare(`SELECT m.id, m.channel, m.body, m.created_at AS createdAt, m.from_id AS fromId,
    ch.nickname AS fromName, ch.gender AS fromGender
    FROM messages m LEFT JOIN characters ch ON ch.user_id = m.from_id
    WHERE m.channel = ? ORDER BY m.id DESC LIMIT ?`).all(channel, limit).reverse();
}

/** 내가 참여한 1:1 대화 목록 */
export function conversations(db, userId) {
  const rows = db.prepare(`
    SELECT channel, MAX(id) AS lastId FROM messages
    WHERE channel LIKE 'dm:%' AND (channel LIKE ? OR channel LIKE ?)
    GROUP BY channel ORDER BY lastId DESC LIMIT 30`).all(`dm:${userId}:%`, `dm:%:${userId}`);
  return rows.map((r) => {
    const [, a, b] = r.channel.split(':').map(Number);
    const other = a === userId ? b : a;
    const last = db.prepare('SELECT body, created_at AS createdAt FROM messages WHERE id=?').get(r.lastId);
    return { userId: other, nickname: getCharacter(db, other)?.nickname ?? '?', last };
  });
}
