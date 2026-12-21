// SQLite 데이터베이스 (Node 내장 node:sqlite 사용 — 별도 DB 서버 불필요)
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DB_PATH = process.env.DB_PATH || resolve(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'couples.db');

export function openDb(path = DB_PATH) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      username    TEXT NOT NULL UNIQUE COLLATE NOCASE,
      pass_hash   TEXT NOT NULL,
      salt        TEXT NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token       TEXT PRIMARY KEY,
      user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS characters (
      user_id      INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      nickname     TEXT NOT NULL UNIQUE COLLATE NOCASE,
      gender       TEXT NOT NULL CHECK (gender IN ('M','F')),
      skin         TEXT NOT NULL,
      hair_style   TEXT NOT NULL,
      hair_color   TEXT NOT NULL,
      top_color    TEXT NOT NULL,
      bottom_color TEXT NOT NULL,
      accessory    TEXT NOT NULL DEFAULT 'none',
      bio          TEXT NOT NULL DEFAULT '',
      updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS likes (
      from_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (from_id, to_id)
    );

    CREATE TABLE IF NOT EXISTS couple_requests (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      from_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      message     TEXT NOT NULL DEFAULT '',
      status      TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending','accepted','declined','cancelled')),
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS couples (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      user_a          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_b          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      started_on      TEXT NOT NULL,             -- YYYY-MM-DD (사귄 날 = D+1)
      affection       INTEGER NOT NULL DEFAULT 0,
      checkin_a       TEXT,                      -- 마지막 출석 날짜
      checkin_b       TEXT,
      chat_gain_day   TEXT,                      -- 채팅 호감도 일일 한도 계산용
      chat_gain_count INTEGER NOT NULL DEFAULT 0,
      active          INTEGER NOT NULL DEFAULT 1,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      ended_at        TEXT
    );

    CREATE TABLE IF NOT EXISTS couple_events (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      couple_id   INTEGER NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
      title       TEXT NOT NULL,
      date        TEXT NOT NULL,                 -- YYYY-MM-DD
      created_by  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS posts (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category    TEXT NOT NULL DEFAULT 'free',
      title       TEXT NOT NULL,
      body        TEXT NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS post_likes (
      post_id     INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS comments (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id     INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body        TEXT NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS messages (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      channel     TEXT NOT NULL,                 -- 'plaza' 또는 'dm:<작은id>:<큰id>'
      from_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body        TEXT NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_messages_channel ON messages(channel, id);
    CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id, id);
    CREATE INDEX IF NOT EXISTS idx_couples_a ON couples(user_a, active);
    CREATE INDEX IF NOT EXISTS idx_couples_b ON couples(user_b, active);
    CREATE INDEX IF NOT EXISTS idx_requests_to ON couple_requests(to_id, status);
  `);
  return db;
}

/** 트랜잭션 헬퍼 */
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
