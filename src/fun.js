// 재미 요소: 오늘의 연애운, 궁합, 하트 위치(시간 시드), 커플 사진
/** 문자열 → 32비트 해시 */
export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** 시드 기반 난수 (mulberry32) */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const todayKey = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }); // YYYY-MM-DD

// ───────── 🪙 소원 분수: 오늘의 연애운 ─────────
const FORTUNES = [
  ['💘', '운명의 상대가 생각보다 가까이 있어요. 오늘 먼저 인사해 보세요!'],
  ['🌸', '작은 칭찬 한마디가 큰 설렘으로 돌아오는 날이에요.'],
  ['☕', '따뜻한 대화가 관계를 한 뼘 더 가깝게 만들어 줘요.'],
  ['🎁', '예상치 못한 선물 같은 하루! 마음을 열어 두세요.'],
  ['🌙', '밤 산책이 행운을 불러요. 광장의 가로등 아래를 걸어 보세요.'],
  ['🍀', '오늘은 무엇을 해도 잘 풀리는 날. 고백하기 딱 좋아요!'],
  ['💌', '미뤄 둔 메시지를 보내 보세요. 기다리던 답장이 올지도 몰라요.'],
  ['🎶', '같은 노래를 좋아하는 사람과 인연이 닿을 수 있어요.'],
  ['🌈', '조금 서운한 일이 있어도 금방 무지개가 떠요. 웃어 넘겨요!'],
  ['🔥', '열정이 넘치는 날! 하지만 너무 서두르지는 말아요.'],
  ['🧸', '애교 한 스푼이 오늘의 비밀 무기예요.'],
  ['⭐', '당신의 매력이 반짝반짝 빛나는 날이에요. 자신감을 가져요!'],
  ['🍰', '달콤한 약속이 생길 예감. 디저트 데이트 어때요?'],
  ['📸', '함께 찍은 사진이 오래 남는 추억이 될 거예요.'],
  ['🌊', '마음이 잔잔한 하루. 진솔한 이야기를 나누기 좋아요.'],
  ['🦋', '새로운 만남에 설렘 주의보! 광장을 한 바퀴 돌아 보세요.'],
  ['💐', '감사 인사를 전하면 관계운이 두 배로 올라가요.'],
  ['🎈', '가벼운 장난이 웃음꽃을 피워요. 이모트로 인사해 보세요!'],
  ['🕯️', '조용히 곁에 있어 주는 것만으로도 큰 힘이 되는 날이에요.'],
  ['💎', '오래 지켜 온 마음이 빛을 보는 날. 진심은 통해요.'],
];
const LUCKY_COLORS = [['핑크', '#ff8fb1'], ['하늘색', '#8fd3ff'], ['라벤더', '#b28dff'], ['민트', '#7bd389'], ['레몬', '#ffd23f'], ['코랄', '#ff6b6b'], ['화이트', '#ffffff']];
const LUCKY_SPOTS = ['분수대 앞', '벤치', 'LOVE ZONE 하트 아치', '꽃밭', '가로등 아래', '광장 가장자리 숲길'];

export function fortuneOf(uid, day = todayKey()) {
  const r = rng(hash(`${uid}|${day}|fortune`));
  const [emoji, text] = FORTUNES[Math.floor(r() * FORTUNES.length)];
  const score = 60 + Math.floor(r() * 41);
  const [colorName, color] = LUCKY_COLORS[Math.floor(r() * LUCKY_COLORS.length)];
  const spot = LUCKY_SPOTS[Math.floor(r() * LUCKY_SPOTS.length)];
  return { emoji, text, score, colorName, color, spot };
}

// ───────── 💞 궁합 ─────────
export function compatibility(a, b) {
  const [x, y] = [a, b].sort();
  const r = rng(hash(`${x}|${y}|love`));
  const score = 42 + Math.floor(r() * 58); // 42~99
  const msg = score >= 90 ? '천생연분! 이건 운명이에요 💍'
    : score >= 78 ? '찰떡궁합! 함께라면 뭐든 즐거워요 💕'
      : score >= 65 ? '알콩달콩 잘 맞는 사이예요 😊'
        : score >= 52 ? '서로 알아 가는 재미가 있는 사이 🌱'
          : '반대가 끌린다! 의외의 케미 기대 ✨';
  return { score, msg };
}

// ───────── 💗 황금 하트 (모두에게 같은 위치: 20초 단위 시드) ─────────
export const HEART_SLOT_SEC = 20;
export const HEARTS_PER_SLOT = 5;
export const currentSlot = (now = Date.now()) => Math.floor(now / 1000 / HEART_SLOT_SEC);

export function heartsOfSlot(slot, isFree) {
  const r = rng(hash(`hearts|${slot}`));
  const out = [];
  for (let i = 0; i < HEARTS_PER_SLOT; i++) {
    for (let tries = 0; tries < 6; tries++) {
      const a = r() * Math.PI * 2;
      const d = 8 + r() * 46;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (isFree(x, z)) { out.push({ key: `${slot}:${i}`, slot, x, z }); break; }
    }
  }
  return out;
}

// ───────── 📸 커플 사진 (폴라로이드 프레임) ─────────
export function composePhoto(srcCanvas, { title, subtitle }) {
  const W = 1080;
  const pad = 40;
  const iw = W - pad * 2;
  const ih = Math.round(Math.min(iw * (srcCanvas.height / srcCanvas.width), iw * 1.25));
  const H = pad + ih + 210;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = '#fffaf7';
  g.fillRect(0, 0, W, H);
  // 원본을 비율 유지하며 가운데 잘라 넣기
  const sr = srcCanvas.width / srcCanvas.height, dr = iw / ih;
  let sx = 0, sy = 0, sw = srcCanvas.width, sh = srcCanvas.height;
  if (sr > dr) { sw = sh * dr; sx = (srcCanvas.width - sw) / 2; } else { sh = sw / dr; sy = (srcCanvas.height - sh) / 2; }
  g.drawImage(srcCanvas, sx, sy, sw, sh, pad, pad, iw, ih);
  g.strokeStyle = 'rgba(0,0,0,0.06)'; g.lineWidth = 2; g.strokeRect(pad, pad, iw, ih);
  g.textAlign = 'center';
  g.fillStyle = '#ff4f81';
  g.font = '64px Jua, "Gowun Dodum", sans-serif';
  g.fillText(title, W / 2, pad + ih + 100);
  g.fillStyle = '#8a7a85';
  g.font = '36px "Gowun Dodum", Jua, sans-serif';
  g.fillText(subtitle, W / 2, pad + ih + 160);
  g.font = '28px sans-serif';
  g.fillText('💕', W - 70, H - 30);
  return cv;
}
