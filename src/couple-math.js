// 디데이 / 기념일 / 호감도 레벨 계산 (순수 함수 — 테스트 가능)
const DAY = 86400000;
const toUTC = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / DAY);
export const addDays = (s, n) => new Date(toUTC(s) + n * DAY).toISOString().slice(0, 10);
/** 사귄 날을 1일로 세는 한국식 D+N */
export const dDay = (startedOn, today) => daysBetween(startedOn, today) + 1;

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

const isLeap = (y) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);

/** 다가오는 기념일 (100일 단위 + 매년 기념일) */
export function upcomingAnniversaries(startedOn, today, count = 4) {
  const out = [];
  const d = dDay(startedOn, today);
  for (let n = Math.max(100, Math.ceil(d / 100) * 100); out.length < 12; n += 100) {
    out.push({ title: `${n}일`, date: addDays(startedOn, n - 1) });
  }
  const [sy, sm, sd] = startedOn.split('-').map(Number);
  for (let y = 1; y <= 30; y++) {
    const yy = sy + y;
    const date = sm === 2 && sd === 29 && !isLeap(yy)
      ? `${yy}-03-01`
      : `${yy}-${String(sm).padStart(2, '0')}-${String(sd).padStart(2, '0')}`;
    out.push({ title: `${y}주년`, date });
  }
  return out
    .filter((a) => daysBetween(today, a.date) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, count)
    .map((a) => ({ ...a, dLeft: daysBetween(today, a.date) }));
}

/** DB 에서 받은 커플 정보에 디데이/레벨/기념일을 붙임 */
export function enrichCouple(c) {
  if (!c) return null;
  return {
    ...c,
    dday: dDay(c.startedOn, c.today),
    level: levelOf(c.affection),
    anniversaries: upcomingAnniversaries(c.startedOn, c.today),
    events: (c.events || []).map((e) => ({ ...e, dLeft: daysBetween(c.today, e.date) })),
  };
}
