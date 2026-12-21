import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import * as S from '../server/services.js';

const look = (nickname, gender) => ({
  nickname, gender, skin: '#ffd9c2', hair_style: 'short', hair_color: '#000000',
  top_color: '#ffffff', bottom_color: '#000000', accessory: 'none',
});

function setup() {
  const db = openDb(':memory:');
  const a = S.register(db, 'romeo', 'secret1').userId;
  const b = S.register(db, 'juliet', 'secret1').userId;
  const c = S.register(db, 'mercutio', 'secret1').userId;
  S.saveCharacter(db, a, look('로미오', 'M'));
  S.saveCharacter(db, b, look('줄리엣', 'F'));
  S.saveCharacter(db, c, look('머큐쇼', 'M'));
  return { db, a, b, c };
}

test('회원가입/로그인/토큰', () => {
  const db = openDb(':memory:');
  const { token } = S.register(db, 'user_1', 'password');
  assert.equal(S.userByToken(db, token).username, 'user_1');
  assert.throws(() => S.register(db, 'USER_1', 'password'), /이미 사용 중/);
  assert.throws(() => S.login(db, 'user_1', 'wrong!!'), /올바르지 않아요/);
  assert.ok(S.login(db, 'user_1', 'password').token);
});

test('커플 신청은 이성에게만, 수락하면 커플이 된다', () => {
  const { db, a, b, c } = setup();
  assert.throws(() => S.requestCouple(db, a, c), /이성에게만/);
  const r = S.requestCouple(db, a, b, '같이 산책해요');
  assert.throws(() => S.requestCouple(db, b, a), /이미 진행 중/);
  assert.throws(() => S.respondRequest(db, r.id, a, true), /찾을 수 없어요/); // 보낸 사람은 수락 불가
  const res = S.respondRequest(db, r.id, b, true, new Date('2026-12-21T03:00:00Z'));
  assert.equal(res.accepted, true);
  const sum = S.coupleSummary(db, a, new Date('2026-12-21T03:00:00Z'));
  assert.equal(sum.dday, 1);
  assert.equal(sum.partner.nickname, '줄리엣');
  assert.throws(() => S.requestCouple(db, c, b), /이미 커플/);
});

test('거절/취소', () => {
  const { db, a, b } = setup();
  const r = S.requestCouple(db, a, b);
  assert.equal(S.respondRequest(db, r.id, b, false).accepted, false);
  assert.equal(S.getActiveCouple(db, a), null);
  const r2 = S.requestCouple(db, a, b);
  S.cancelRequest(db, r2.id, a);
  assert.equal(S.pendingRequests(db, b).length, 0);
});

test('디데이와 기념일 계산', () => {
  assert.equal(S.dDay('2026-12-21', '2026-12-21'), 1);
  assert.equal(S.dDay('2026-09-13', '2026-12-21'), 100);
  const ann = S.upcomingAnniversaries('2026-09-13', '2026-12-21');
  assert.deepEqual(ann[0], { title: '100일', date: '2026-12-21', dLeft: 0 });
  assert.equal(ann[1].title, '200일');
  assert.equal(S.upcomingAnniversaries('2024-02-29', '2025-01-01').find((x) => x.title === '1주년').date, '2025-03-01');
});

test('호감도: 출석, 채팅 한도, 레벨', () => {
  const { db, a, b } = setup();
  const r = S.requestCouple(db, a, b);
  const now = new Date('2026-12-21T03:00:00Z');
  const { coupleId } = S.respondRequest(db, r.id, b, true, now);
  assert.equal(S.checkin(db, a, now).gained, 5);
  assert.throws(() => S.checkin(db, a, now), /이미 출석/);
  assert.equal(S.checkin(db, b, now).gained, 10); // 둘 다 출석 보너스
  for (let i = 0; i < 25; i++) S.chatAffection(db, coupleId, now);
  const s = S.coupleSummary(db, a, now);
  assert.equal(s.affection, 15 + S.GAINS.chatDailyCap);
  assert.equal(S.levelOf(0).level, 1);
  assert.equal(S.levelOf(150).name, '알콩달콩 연인');
  assert.equal(S.levelOf(5000).next, null);
});

test('시작일 변경, 디데이 이벤트, 헤어지기', () => {
  const { db, a, b } = setup();
  const now = new Date('2026-12-21T03:00:00Z');
  S.respondRequest(db, S.requestCouple(db, a, b).id, b, true, now);
  assert.throws(() => S.setStartDate(db, a, '2027-01-01', now), /미래/);
  assert.throws(() => S.setStartDate(db, a, '2026-02-30', now), /형식/);
  assert.equal(S.setStartDate(db, a, '2026-01-01', now).dday, 355);
  S.addEvent(db, b, '제주 여행', '2026-12-31');
  const ev = S.coupleSummary(db, a, now).events[0];
  assert.equal(ev.dLeft, 10);
  S.deleteEvent(db, a, ev.id);
  S.breakUp(db, a);
  assert.equal(S.coupleSummary(db, b), null);
});

test('게시판: 글, 좋아요, 댓글, 권한', () => {
  const { db, a, b } = setup();
  const id = S.createPost(db, a, { title: '첫 데이트 코스 추천', body: '한강 피크닉!', category: 'date' });
  assert.equal(S.togglePostLike(db, b, id).likes, 1);
  S.addComment(db, b, id, '좋아요');
  const p = S.getPost(db, id, b);
  assert.equal(p.likedByMe, true);
  assert.equal(p.commentList[0].author, '줄리엣');
  assert.equal(S.listPosts(db, { category: 'date' }).total, 1);
  assert.equal(S.listPosts(db, { q: '한강' }).total, 1);
  assert.throws(() => S.deletePost(db, b, id), /삭제할 수 있는/);
  S.deletePost(db, a, id);
  assert.equal(S.listPosts(db).total, 0);
});

test('채팅 기록과 대화 목록', () => {
  const { db, a, b } = setup();
  S.saveMessage(db, 'plaza', a, '안녕하세요');
  S.saveMessage(db, S.dmChannel(a, b), a, '안녕 줄리엣');
  S.saveMessage(db, S.dmChannel(b, a), b, '안녕 로미오');
  assert.equal(S.history(db, 'plaza').length, 1);
  assert.equal(S.history(db, S.dmChannel(a, b)).length, 2);
  const conv = S.conversations(db, b);
  assert.equal(conv[0].nickname, '로미오');
  assert.equal(conv[0].last.body, '안녕 로미오');
});
