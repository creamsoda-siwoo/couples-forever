import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dDay, upcomingAnniversaries, levelOf, enrichCouple } from '../src/couple-math.js';

test('디데이: 사귄 날이 D+1', () => {
  assert.equal(dDay('2026-12-21', '2026-12-21'), 1);
  assert.equal(dDay('2026-09-13', '2026-12-21'), 100);
});

test('기념일: 100일 단위와 주년', () => {
  const ann = upcomingAnniversaries('2026-09-13', '2026-12-21');
  assert.deepEqual(ann[0], { title: '100일', date: '2026-12-21', dLeft: 0 });
  assert.equal(ann[1].title, '200일');
  // 2/29 시작이면 평년 기념일은 3/1
  assert.equal(upcomingAnniversaries('2024-02-29', '2025-01-01', 10).find((x) => x.title === '1주년').date, '2025-03-01');
  // 오래 사귄 커플도 기념일이 나와야 함
  assert.equal(upcomingAnniversaries('2000-01-01', '2026-12-21').length, 4);
});

test('호감도 레벨', () => {
  assert.equal(levelOf(0).level, 1);
  assert.equal(levelOf(150).name, '알콩달콩 연인');
  assert.equal(levelOf(5000).next, null);
  assert.equal(levelOf(100).progress, 0.5);
});

test('enrichCouple', () => {
  const c = enrichCouple({ startedOn: '2026-12-01', today: '2026-12-21', affection: 60, events: [{ id: 1, title: '여행', date: '2026-12-31' }] });
  assert.equal(c.dday, 21);
  assert.equal(c.level.name, '설레는 사이');
  assert.equal(c.events[0].dLeft, 10);
});
