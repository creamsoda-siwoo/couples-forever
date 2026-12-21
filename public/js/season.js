// 현재 날짜/시간 → 계절, 낮밤, 특별한 날 (실시간 반영)
// 미리보기: ?season=spring|summer|autumn|winter&hour=0~23 쿼리로 강제 지정 가능

export const SEASONS = {
  spring: { name: '봄', emoji: '🌸' },
  summer: { name: '여름', emoji: '🌻' },
  autumn: { name: '가을', emoji: '🍁' },
  winter: { name: '겨울', emoji: '❄️' },
};

const params = new URLSearchParams(location.search);

export function seasonOf(date) {
  const forced = params.get('season');
  if (forced && SEASONS[forced]) return forced;
  const m = date.getMonth() + 1;
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if (m >= 9 && m <= 11) return 'autumn';
  return 'winter';
}

/** 시각(0~24, 소수) — 미리보기용 hour 파라미터 지원 */
export function hourOf(date) {
  const forced = params.get('hour');
  if (forced !== null && !Number.isNaN(Number(forced))) return Number(forced) % 24;
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
}

// 계절별 대략적인 일출/일몰 (서울 기준)
const SUN = {
  spring: [6.2, 19.0],
  summer: [5.3, 19.8],
  autumn: [6.6, 18.2],
  winter: [7.6, 17.4],
};

/**
 * 하루 중 빛 상태. daylight: 0(밤)~1(한낮), dusk: 노을 강도 0~1, sunAngle: 해의 위치(라디안)
 */
export function dayState(season, hour) {
  const [rise, set] = SUN[season];
  const span = set - rise;
  const t = (hour - rise) / span; // 0=일출, 1=일몰
  const sunAngle = t * Math.PI; // 0~π 동안 하늘 위
  const ramp = 0.9; // 일출/일몰 전후 전환 시간(시간)
  const smooth = (x) => Math.min(1, Math.max(0, x)) ** 2 * (3 - 2 * Math.min(1, Math.max(0, x)));
  const up = smooth((hour - rise + ramp / 2) / ramp);
  const down = smooth((set + ramp / 2 - hour) / ramp);
  const daylight = Math.min(up, down);
  const duskDist = Math.min(Math.abs(hour - rise), Math.abs(hour - set));
  const dusk = Math.max(0, 1 - duskDist / 1.1);
  return { daylight, dusk, sunAngle, isNight: daylight < 0.25 };
}

/** 특별한 날 (한국 커플 기념일 위주) */
export function specialDay(date) {
  const m = date.getMonth() + 1, d = date.getDate();
  const key = `${m}-${d}`;
  const map = {
    '1-1': '🎍 새해 복 많이 받으세요!',
    '2-14': '🍫 발렌타인데이',
    '3-14': '🍬 화이트데이',
    '4-14': '🖤 블랙데이 (솔로 짜장면 데이)',
    '5-14': '🌹 로즈데이',
    '7-7': '🌌 칠석 — 견우와 직녀가 만나는 날',
    '11-11': '🥢 빼빼로데이',
    '12-24': '🎄 크리스마스 이브',
    '12-25': '🎅 메리 크리스마스',
    '12-31': '🎆 올해의 마지막 날',
  };
  return map[key] ?? null;
}

export const isChristmasSeason = (date) => date.getMonth() === 11 && !params.get('season') || params.get('season') === 'winter';

export function seasonLabel(date) {
  const s = seasonOf(date);
  return `${SEASONS[s].emoji} ${SEASONS[s].name}`;
}
