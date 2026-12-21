import { test } from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import { createApp } from '../server/index.js';

const once = (sock, ev) => new Promise((r) => sock.once(ev, r));

test('REST + 소켓: 커플 성립, 실시간 채팅, 호감도', async () => {
  const { http } = createApp({ dbPath: ':memory:' });
  await new Promise((r) => http.listen(0, r));
  const base = `http://localhost:${http.address().port}`;
  const call = async (path, token, method = 'GET', body) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json() };
  };
  const look = { skin: '#ffd9c2', hair_style: 'bob', hair_color: '#000000', top_color: '#ffffff', bottom_color: '#000000', accessory: 'cap' };

  const A = (await call('/api/register', null, 'POST', { username: 'boy', password: 'secret1' })).data;
  const B = (await call('/api/register', null, 'POST', { username: 'girl', password: 'secret1' })).data;
  assert.equal((await call('/api/couple/requests', A.token, 'POST', { toId: B.userId })).status, 400); // 캐릭터 없음
  await call('/api/character', A.token, 'PUT', { ...look, nickname: '철수', gender: 'M' });
  await call('/api/character', B.token, 'PUT', { ...look, nickname: '영희', gender: 'F' });

  const sa = connect(base, { auth: { token: A.token } });
  const initA = await once(sa, 'init');
  assert.equal(initA.me.nickname, '철수');
  const sb = connect(base, { auth: { token: B.token } });
  const [joined, initB] = await Promise.all([once(sa, 'player:join'), once(sb, 'init')]);
  assert.equal(joined.nickname, '영희');
  assert.equal(initB.players.length, 1);

  // 커플 신청 → 실시간 알림 → 수락
  const reqP = once(sb, 'couple:request');
  const req = (await call('/api/couple/requests', A.token, 'POST', { toId: B.userId, message: '사귀자' })).data;
  assert.equal((await reqP).message, '사귀자');
  const formedP = once(sa, 'couple:update');
  await call(`/api/couple/requests/${req.id}/respond`, B.token, 'POST', { accept: true });
  const formed = await formedP;
  assert.equal(formed.reason, 'formed');
  assert.equal(formed.summary.dday, 1);

  // 커플 1:1 채팅 → 상대에게 전달 + 호감도 +1
  const dmP = once(sb, 'chat:dm');
  const affP = once(sb, 'couple:update');
  sa.emit('chat:dm', { to: B.userId, body: '보고 싶어' });
  assert.equal((await dmP).body, '보고 싶어');
  assert.equal((await affP).summary.affection, 1);

  // 광장 채팅
  const plazaP = once(sa, 'chat:plaza');
  await new Promise((r) => setTimeout(r, 450));
  sb.emit('chat:plaza', '모두 안녕!');
  assert.equal((await plazaP).fromName, '영희');

  // 위치 동기화
  const moveP = once(sb, 'player:move');
  sa.emit('move', { x: 3, z: 4, ry: 1, moving: true });
  const mv = await moveP;
  assert.deepEqual([mv.x, mv.z], [3, 4]);

  // 게시판
  const post = await call('/api/posts', B.token, 'POST', { title: '안녕', body: '첫 글', category: 'free' });
  assert.equal(post.data.author, '영희');

  sa.close(); sb.close();
  await new Promise((r) => http.close(r));
});
