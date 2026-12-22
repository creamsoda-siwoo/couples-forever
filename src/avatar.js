// 귀여운 2등신 캐릭터를 기본 도형으로 조립
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const DEFAULT_LOOK = {
  gender: 'F',
  skin: '#ffd9c2',
  hair_style: 'long',
  hair_color: '#5a3825',
  top_color: '#ff8fb1',
  bottom_color: '#5b6ee1',
  accessory: 'ribbon',
};

const mat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0, ...opts });
const capsule = (r, len, m) => new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 14), m);
const sphere = (r, m, ws = 20, hs = 16) => new THREE.Mesh(new THREE.SphereGeometry(r, ws, hs), m);

/** 곱슬펌: 작은 구슬 수십 개를 하나의 지오메트리로 합침 (머리마다 재사용) */
let curlGeo = null;
function curlGeometry() {
  if (curlGeo) return curlGeo;
  const parts = [];
  const N = 70;
  for (let i = 0; i < N; i++) {
    // 피보나치 분포로 머리 윗부분을 고르게 덮기
    const y = 1 - (i / (N - 1)) * 1.25;
    if (y < -0.2) continue;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const th = i * 2.39996;
    const x = Math.cos(th) * r, z = Math.sin(th) * r;
    if (y < 0.42 && z > 0.55 && Math.abs(x) < 0.75) continue; // 얼굴 쪽은 비우기
    const g = new THREE.SphereGeometry(0.085 + (i % 3) * 0.012, 10, 8);
    g.translate(x * 0.5, y * 0.5 + 0.02, z * 0.5);
    parts.push(g);
  }
  // 이마 위 곱슬 앞머리
  for (let i = 0; i < 6; i++) {
    const a = -0.75 + i * 0.3;
    const g = new THREE.SphereGeometry(0.075, 10, 8);
    g.translate(Math.sin(a) * 0.43, 0.24 + (i % 2) * 0.03, Math.cos(a) * 0.43);
    parts.push(g);
  }
  curlGeo = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  return curlGeo;
}

/** 아래로 갈수록 뾰족해지는 물방울 모양 (앞머리 한 가닥) */
let lockGeo = null;
function lockGeometry() {
  if (lockGeo) return lockGeo;
  lockGeo = new THREE.SphereGeometry(0.1, 14, 12);
  const pos = lockGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 0.1;
    if (y < 0) { const k = 1 + y * 0.8; pos.setX(i, pos.getX(i) * k); pos.setZ(i, pos.getZ(i) * (0.6 + 0.4 * k)); }
  }
  lockGeo.computeVertexNormals();
  return lockGeo;
}

function shade(hex, f) {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, f);
  return c;
}

// ───────── 얼굴 (캔버스에 그린 눈·눈썹·볼터치·입을 머리 앞에 붙임) ─────────
const FACE_R = 0.46;
const FACE = { w: 1.9, h: 1.5, e0: -0.08 }; // 얼굴 텍스처가 덮는 각도(라디안)
const faceCache = new Map();

/** 머리 표면 좌표(y, x) → 캔버스 픽셀 */
function facePx(x, y) {
  const e = Math.asin(y / FACE_R);
  const a = Math.asin(x / (FACE_R * Math.cos(e)));
  return [256 + (a / FACE.w) * 512, 256 - ((e - FACE.e0) / FACE.h) * 512];
}

function eyeColors(hairHex) {
  const hsl = new THREE.Color(hairHex).getHSL({});
  let h = hsl.h; let s = Math.min(0.75, hsl.s + 0.1);
  if (hsl.s < 0.15 || hsl.l < 0.2) { h = 0.07; s = 0.5; } // 검정/흰머리 → 갈색 눈동자
  const css = (l, ss = s) => `#${new THREE.Color().setHSL(h, ss, l).getHexString()}`;
  return { top: css(0.1, 0.45), mid: css(0.3), low: css(0.55, 0.7), glow: css(0.75, 0.8) };
}

function faceTexture(gender, hairHex, state) {
  const key = `${gender}|${hairHex}|${state}`;
  if (faceCache.has(key)) return faceCache.get(key);
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const g = cv.getContext('2d');
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const F = gender === 'F';
  const ink = '#2b1b2c';
  const ec = eyeColors(hairHex);

  // 볼터치
  for (const s of [-1, 1]) {
    const [bx, by] = facePx(s * 0.265, -0.115);
    const grd = g.createRadialGradient(bx, by, 2, bx, by, 50);
    grd.addColorStop(0, 'rgba(255,120,150,0.6)');
    grd.addColorStop(1, 'rgba(255,120,150,0)');
    g.fillStyle = grd;
    g.beginPath(); g.ellipse(bx, by, 52, 32, 0, 0, Math.PI * 2); g.fill();
    if (F) { // 반짝이 사선
      g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 3;
      for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(bx + i * 13 - 4, by + 7); g.lineTo(bx + i * 13 + 4, by - 7); g.stroke(); }
    }
  }

  // 눈썹
  const brow = `#${shade(hairHex, -0.12).getHexString()}`;
  for (const s of [-1, 1]) {
    const [x, y] = facePx(s * 0.165, 0.1);
    g.strokeStyle = brow; g.lineWidth = F ? 6 : 9;
    g.beginPath(); g.moveTo(x - 24, y + 5 - s * 2); g.quadraticCurveTo(x, y - 8, x + 24, y + 5 + s * 2); g.stroke();
  }

  // 눈
  for (const s of [-1, 1]) {
    const [x, y] = facePx(s * 0.17, -0.035);
    g.save(); g.translate(x, y);
    if (state === 'open') {
      const rx = 35, ry = 56;
      const grd = g.createLinearGradient(0, -ry, 0, ry);
      grd.addColorStop(0, ec.top); grd.addColorStop(0.45, ec.mid); grd.addColorStop(1, ec.low);
      g.fillStyle = grd;
      g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(20,10,24,0.85)';
      g.beginPath(); g.ellipse(0, 4, 14, 24, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = ec.glow; g.globalAlpha = 0.65;
      g.beginPath(); g.ellipse(0, 32, 18, 11, 0, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
      g.fillStyle = '#ffffff';
      g.beginPath(); g.ellipse(-11, -21, 12, 16, -0.3, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(13, 22, 6, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 0.5; g.beginPath(); g.arc(-14, 18, 3.5, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
      // 윗눈꺼풀 라인
      g.strokeStyle = ink; g.lineWidth = F ? 10 : 8;
      g.beginPath(); g.ellipse(0, 0, rx + 2, ry + 1, 0, Math.PI * 1.12, Math.PI * 1.88); g.stroke();
      if (F) { // 속눈썹
        g.lineWidth = 6;
        g.beginPath(); g.moveTo(s * 29, -40); g.quadraticCurveTo(s * 42, -46, s * 48, -57); g.stroke();
        g.beginPath(); g.moveTo(s * 35, -27); g.quadraticCurveTo(s * 47, -30, s * 55, -38); g.stroke();
      }
    } else if (state === 'blink') {
      g.strokeStyle = ink; g.lineWidth = 8;
      g.beginPath(); g.moveTo(-30, 6); g.quadraticCurveTo(0, 22, 30, 6); g.stroke();
      if (F) { g.lineWidth = 5; g.beginPath(); g.moveTo(s * 28, 8); g.lineTo(s * 40, 0); g.stroke(); }
    } else { // happy  ^ ^
      g.strokeStyle = ink; g.lineWidth = 9;
      g.beginPath(); g.moveTo(-30, 16); g.quadraticCurveTo(0, -26, 30, 16); g.stroke();
    }
    g.restore();
  }

  // 코
  const [nx, ny] = facePx(0, -0.1);
  g.fillStyle = 'rgba(190,110,95,0.35)';
  g.beginPath(); g.ellipse(nx, ny, 6, 4, 0, 0, Math.PI * 2); g.fill();

  // 입
  const [mx, my] = facePx(0, -0.175);
  if (state === 'happy') {
    g.fillStyle = '#b8435a';
    g.beginPath(); g.moveTo(mx - 22, my - 6); g.quadraticCurveTo(mx, my - 2, mx + 22, my - 6); g.quadraticCurveTo(mx + 18, my + 26, mx, my + 26); g.quadraticCurveTo(mx - 18, my + 26, mx - 22, my - 6); g.fill();
    g.fillStyle = '#ff8fa3';
    g.beginPath(); g.ellipse(mx, my + 16, 11, 7, 0, 0, Math.PI * 2); g.fill();
  } else {
    g.strokeStyle = '#b8435a'; g.lineWidth = 6;
    g.beginPath();
    if (F) { g.moveTo(mx - 16, my); g.quadraticCurveTo(mx - 8, my + 10, mx, my + 2); g.quadraticCurveTo(mx + 8, my + 10, mx + 16, my); }
    else { g.moveTo(mx - 15, my); g.quadraticCurveTo(mx, my + 12, mx + 15, my); }
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  faceCache.set(key, tex);
  return tex;
}

export class Avatar {
  constructor(look = DEFAULT_LOOK) {
    this.group = new THREE.Group();
    this.rig = new THREE.Group(); // 애니메이션용 (점프/회전)
    this.group.add(this.rig);
    this.t = Math.random() * 10;
    this.emote = null;
    this.emoteT = 0;
    this.blinkIn = 1 + Math.random() * 3;
    this.blinkLeft = 0;
    this.build(look);
  }

  dispose() {
    this.rig.traverse((o) => {
      if (o.geometry && o.geometry !== lockGeo && o.geometry !== curlGeo) o.geometry.dispose();
      if (o.material) o.material.dispose(); // 얼굴 텍스처는 캐시라 남겨 둠
    });
  }

  build(look) {
    this.dispose();
    this.rig.clear();
    this.look = { ...DEFAULT_LOOK, ...look };
    const L = this.look;
    const F = L.gender === 'F';
    const skinC = new THREE.Color(L.skin);
    const skin = mat(L.skin, { roughness: 0.6, emissive: skinC.clone().multiplyScalar(0.14) });
    const top = mat(L.top_color);
    const bottom = mat(L.bottom_color);
    const hair = mat(L.hair_color, { roughness: 0.45 });
    const white = mat('#fffaf5');
    const accent = new THREE.Color(L.top_color).getHSL({}).l > 0.85 ? '#ff6f9a' : '#ffffff';
    const shoe = mat(F ? shade(L.bottom_color, -0.28) : '#3a2f35', { roughness: 0.4 });

    // 다리
    const legGap = 0.12;
    this.legs = [-1, 1].map((s) => {
      const pivot = new THREE.Group();
      pivot.position.set(s * legGap, 0.52, 0);
      const leg = capsule(0.095, 0.3, F ? skin : bottom);
      leg.position.y = -0.24;
      pivot.add(leg);
      if (F) {
        const sock = capsule(0.102, 0.07, white);
        sock.position.y = -0.36;
        pivot.add(sock);
      }
      const foot = sphere(0.12, shoe);
      foot.scale.set(1, 0.62, 1.45);
      foot.position.set(0, -0.45, 0.04);
      pivot.add(foot);
      this.rig.add(pivot);
      return pivot;
    });

    // 몸통
    const body = capsule(0.29, 0.38, top);
    body.position.y = 0.92;
    body.scale.set(1, 1, 0.82);
    this.rig.add(body);
    if (F) {
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.45, 0.4, 28, 1, true), bottom);
      skirt.material.side = THREE.DoubleSide;
      skirt.position.y = 0.6;
      const frill = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.035, 8, 40), mat(new THREE.Color(L.bottom_color).getHSL({}).l > 0.85 ? L.top_color : '#ffffff'));
      frill.rotation.x = Math.PI / 2;
      frill.position.y = 0.41;
      // 가슴 리본
      const bow = new THREE.Group();
      const bm = mat(accent);
      for (const s of [-1, 1]) {
        const w = sphere(0.07, bm, 12, 10);
        w.scale.set(1.1, 0.75, 0.45);
        w.position.x = s * 0.07;
        w.rotation.z = s * 0.35;
        bow.add(w);
      }
      bow.add(sphere(0.035, bm, 10, 8));
      bow.position.set(0, 1.16, 0.235);
      this.rig.add(skirt, frill, bow);
    } else {
      const pants = capsule(0.3, 0.12, bottom);
      pants.position.y = 0.62;
      pants.scale.set(1, 0.8, 0.84);
      const belt = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.03, 8, 32), mat('#4a3426', { roughness: 0.4 }));
      belt.rotation.x = Math.PI / 2;
      belt.scale.set(1, 0.84, 1);
      belt.position.y = 0.74;
      this.rig.add(pants, belt);
      for (const y of [1.02, 0.88]) {
        const b = sphere(0.025, white, 8, 6);
        b.position.set(0, y, 0.245);
        this.rig.add(b);
      }
    }

    // 팔
    this.arms = [-1, 1].map((s) => {
      const pivot = new THREE.Group();
      pivot.position.set(s * 0.35, 1.14, 0);
      const arm = capsule(0.08, 0.34, top);
      arm.position.y = -0.23;
      const hand = sphere(0.085, skin);
      hand.position.y = -0.45;
      pivot.add(arm, hand);
      pivot.rotation.z = s * 0.12;
      this.rig.add(pivot);
      return pivot;
    });

    // 머리
    this.head = new THREE.Group();
    this.head.position.y = 1.62;
    this.rig.add(this.head);
    const face = sphere(FACE_R, skin, 32, 24);
    this.head.add(face);
    for (const s of [-1, 1]) {
      const ear = sphere(0.075, skin, 12, 10);
      ear.scale.set(0.55, 1, 0.7);
      ear.position.set(s * (F ? 0.43 : 0.475), -0.04, -0.02);
      this.head.add(ear);
    }
    const faceGeo = new THREE.SphereGeometry(FACE_R + 0.003, 40, 32,
      Math.PI / 2 - FACE.w / 2, FACE.w, Math.PI / 2 - FACE.e0 - FACE.h / 2, FACE.h);
    const tex = faceTexture(L.gender, L.hair_color, 'open');
    this.faceMat = new THREE.MeshStandardMaterial({
      map: tex, transparent: true, depthWrite: false, roughness: 0.6,
      emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.18,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.faceState = 'open';
    this.head.add(new THREE.Mesh(faceGeo, this.faceMat));

    this.buildHair(L.hair_style, hair, L.hair_color);
    this.buildAccessory(L.accessory);

    this.rig.traverse((o) => { if (o.isMesh && o.material !== this.faceMat) o.castShadow = true; });
  }

  setFace(state) {
    if (this.faceState === state) return;
    this.faceState = state;
    const tex = faceTexture(this.look.gender, this.look.hair_color, state);
    this.faceMat.map = tex;
    this.faceMat.emissiveMap = tex;
  }

  buildHair(style, hair, hairHex) {
    const H = this.head;
    const R = 0.49;
    const add = (m) => { H.add(m); return m; };
    const shell = (r, t0, t1, gap = 0) => {
      const geo = new THREE.SphereGeometry(r, 36, 14, Math.PI / 2 + gap / 2, Math.PI * 2 - gap, t0, t1 - t0);
      const m = new THREE.Mesh(geo, hair);
      m.material.side = THREE.DoubleSide;
      return add(m);
    };
    const onHead = (m, a, e, r = R) => { // a: 앞에서 옆으로 각도, e: 위아래 각도
      m.position.set(r * Math.cos(e) * Math.sin(a), r * Math.sin(e), r * Math.cos(e) * Math.cos(a));
      m.lookAt(m.position.clone().multiplyScalar(2).add(H.position).sub(H.position));
      return add(m);
    };
    const MALE = ['short', 'spiky', 'twoblock', 'comma', 'dandy', 'slick', 'curly', 'buzz'];
    // 짧게 민 부분: 머리색과 피부색의 중간 (까슬한 느낌)
    const stubble = mat(new THREE.Color(hairHex).lerp(new THREE.Color(this.look.skin), 0.38), { roughness: 0.95 });
    const shellM = (r, t0, t1, gap, m) => { const x = shell(r, t0, t1, gap); x.material = m; x.material.side = THREE.DoubleSide; return x; };
    const male = MALE.includes(style);
    const lock = (a, e, sx, sy, rz, r = R) => {
      const b = new THREE.Mesh(lockGeometry(), hair);
      b.scale.set(sx, sy, 0.5);
      onHead(b, a, e, r);
      b.rotateX(0.3);
      b.rotateZ(rz);
      return b;
    };

    // 정수리 + 뒷머리
    if (style === 'buzz') { // 반삭: 머리에 딱 붙게
      shellM(0.472, 0, Math.PI * 0.37, 0, stubble);
      shellM(0.472, Math.PI * 0.36, Math.PI * 0.62, 2.3, stubble);
    } else if (style === 'twoblock') { // 옆·뒤는 짧게, 윗머리는 풍성하게
      shellM(0.474, Math.PI * 0.3, Math.PI * 0.62, 2.4, stubble);
      shell(0.505, 0, Math.PI * 0.33);
    } else if (style === 'slick') { // 이마가 드러나도록 헤어라인을 높게
      shell(R, 0, Math.PI * 0.3);
      shell(R, Math.PI * 0.29, Math.PI * 0.66, 2.4);
    } else {
      shell(R, 0, Math.PI * 0.37);
      shell(R, Math.PI * 0.36, Math.PI * (male ? 0.66 : 0.72), 2.4);
    }

    // 앞머리
    if (style === 'short' || style === 'spiky') { // 옆으로 넘긴 앞머리
      for (let i = 0; i < 6; i++) lock(-0.8 + i * 0.32, 0.53, 1.2, 1.25 + (i % 2) * 0.2, -0.6);
    } else if (style === 'twoblock') { // 내린 앞머리를 살짝 한쪽으로
      for (let i = 0; i < 7; i++) {
        const a = -0.78 + i * 0.26;
        lock(a, 0.56, 1.1, 1.55 + (i % 2 ? -0.15 : 0.1), -0.25 - a * 0.1, 0.51);
      }
    } else if (style === 'dandy') { // 가지런히 내린 댄디컷
      for (let i = 0; i < 8; i++) {
        const a = -0.86 + i * 0.246;
        lock(a, 0.55 - Math.abs(a) * 0.04, 1.05, 1.42 + (i % 2 ? -0.08 : 0), -a * 0.15);
      }
    } else if (style === 'comma') { // 쉼표머리: 한쪽으로 넘기고 끝을 C자로 말기
      for (let i = 0; i < 6; i++) lock(-0.85 + i * 0.27, 0.55, 1.15, 1.5 + (i % 2) * 0.12, 0.5);
      const curl = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.034, 8, 18, Math.PI * 1.5), hair);
      onHead(curl, 0.62, 0.3, R + 0.02);
      curl.rotateZ(1.2);
    } else if (style === 'slick') { // 포마드: 앞머리를 세워 뒤로 넘긴 볼륨
      const quiff = capsule(0.17, 0.32, hair);
      quiff.rotation.x = Math.PI / 2 + 0.3;
      quiff.scale.set(1.65, 1, 1);
      quiff.position.set(0.03, 0.37, 0.06);
      add(quiff);
      const front = sphere(0.17, hair, 20, 14);
      front.scale.set(1.6, 0.95, 0.9);
      front.position.set(0.03, 0.4, 0.25);
      add(front);
    } else if (style === 'curly') {
      add(new THREE.Mesh(curlGeometry(), hair));
    } else if (style !== 'buzz') { // 여자 머리: 풀뱅
      for (let i = 0; i < 9; i++) {
        const a = -0.96 + i * 0.24;
        lock(a, 0.55 - Math.abs(a) * 0.05, 1.0, 1.5 + (i % 2 ? -0.25 : 0.1), -a * 0.4);
      }
    }

    // 천사링 (머릿결 광택)
    const sheen = new THREE.Mesh(
      new THREE.SphereGeometry(R + 0.006, 36, 3, Math.PI / 2 - 1.3, 2.6, Math.PI * 0.2, 0.09),
      mat(shade(hairHex, 0.2), { roughness: 0.25, transparent: true, opacity: 0.4, depthWrite: false }),
    );
    if (style !== 'buzz' && style !== 'curly') add(sheen);

    const sideLocks = (len, y, r = 0.08) => {
      for (const s of [-1, 1]) {
        const l = capsule(r, len, hair);
        l.position.set(s * 0.41, y, 0.13);
        l.rotation.z = s * 0.08;
        add(l);
      }
    };

    if (style === 'long') {
      const fall = capsule(0.37, 0.6, hair);
      fall.scale.set(1.18, 1, 0.55);
      fall.position.set(0, -0.45, -0.2);
      add(fall);
      sideLocks(0.5, -0.3);
    } else if (style === 'bob') {
      shell(0.515, Math.PI * 0.3, Math.PI * 0.73, 2.05);
      sideLocks(0.16, -0.2, 0.085);
    } else if (style === 'twin') {
      for (const s of [-1, 1]) {
        const tail = capsule(0.13, 0.46, hair);
        tail.position.set(s * 0.56, -0.3, -0.12);
        tail.rotation.z = s * 0.28;
        const tip = sphere(0.1, hair);
        tip.position.set(s * 0.68, -0.68, -0.12);
        const tie = sphere(0.075, mat('#ff5d8f'));
        tie.position.set(s * 0.47, 0.02, -0.12);
        add(tail); add(tip); add(tie);
      }
      sideLocks(0.2, -0.15);
    } else if (style === 'bun') {
      const bun = sphere(0.2, hair);
      bun.position.set(0, 0.47, -0.18);
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.03, 8, 24), mat('#ff5d8f'));
      band.position.set(0, 0.36, -0.14);
      band.rotation.x = Math.PI / 2 - 0.4;
      add(bun); add(band);
      sideLocks(0.18, -0.13, 0.065);
    } else if (style === 'spiky') {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.32, 10), hair);
        spike.position.set(Math.cos(a) * 0.24, 0.43, Math.sin(a) * 0.24 - 0.06);
        spike.rotation.set(Math.sin(a) * 0.7 - 0.25, 0, -Math.cos(a) * 0.7);
        add(spike);
      }
    }
    if (male && style !== 'buzz' && style !== 'twoblock') { // 구레나룻
      for (const s of [-1, 1]) {
        const sb = capsule(0.06, 0.08, hair);
        sb.position.set(s * 0.43, 0.02, 0.06);
        add(sb);
      }
    }
  }

  buildAccessory(acc) {
    const H = this.head;
    if (acc === 'cap') {
      const m = mat(shade(this.look.top_color, -0.1));
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.53, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), m);
      dome.position.y = 0.2;
      dome.scale.set(0.98, 0.72, 0.98);
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 24, 1, false, -Math.PI / 2, Math.PI), m);
      brim.position.set(0, 0.19, 0.44);
      brim.scale.z = 1.1;
      brim.rotation.x = -0.12;
      const btn = sphere(0.04, m);
      btn.position.y = 0.61;
      H.add(dome, brim, btn);
    } else if (acc === 'beanie') {
      const m = mat('#e85d75', { roughness: 0.9 });
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.53, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), m);
      dome.position.y = 0.16;
      dome.scale.y = 0.95;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.505, 0.065, 10, 32), mat('#ffffff', { roughness: 0.9 }));
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.2;
      const pom = sphere(0.12, mat('#ffffff', { roughness: 1 }));
      pom.position.y = 0.7;
      H.add(dome, rim, pom);
    } else if (acc === 'ribbon') {
      const m = mat('#ff4f81', { roughness: 0.4 });
      const g = new THREE.Group();
      for (const s of [-1, 1]) {
        const wing = sphere(0.12, m, 14, 10);
        wing.scale.set(1.15, 0.8, 0.45);
        wing.position.x = s * 0.12;
        wing.rotation.z = s * 0.35;
        g.add(wing);
        const tail = capsule(0.035, 0.1, m);
        tail.position.set(s * 0.05, -0.1, 0);
        tail.rotation.z = s * 0.5;
        g.add(tail);
      }
      g.add(sphere(0.055, m));
      g.position.set(0.25, 0.4, 0.12);
      g.rotation.set(-0.3, 0.45, -0.35);
      H.add(g);
    } else if (acc === 'glasses') {
      const m = mat('#3b2a2a', { metalness: 0.3, roughness: 0.35 });
      const lens = new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.12, roughness: 0.1 });
      for (const s of [-1, 1]) {
        const g = new THREE.Group();
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.014, 8, 28), m);
        const glass = new THREE.Mesh(new THREE.CircleGeometry(0.1, 24), lens);
        g.add(ring, glass);
        g.position.set(s * 0.165, -0.03, 0.46);
        g.rotation.y = s * 0.32;
        H.add(g);
      }
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.018, 0.018), m);
      bridge.position.set(0, -0.01, 0.48);
      H.add(bridge);
    } else if (acc === 'flower') {
      const g = new THREE.Group();
      for (let i = 0; i < 5; i++) {
        const p = sphere(0.06, mat('#ffc2d6'));
        p.scale.z = 0.5;
        const a = (i / 5) * Math.PI * 2;
        p.position.set(Math.cos(a) * 0.075, Math.sin(a) * 0.075, 0);
        g.add(p);
      }
      g.add(sphere(0.045, mat('#ffcc33')));
      g.position.set(-0.36, 0.28, 0.27);
      g.rotation.y = -0.75;
      H.add(g);
    } else if (acc === 'crown') {
      const gold = mat('#ffcf3f', { metalness: 0.7, roughness: 0.25, emissive: '#3a2a00' });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.1, 20, 1, true), gold);
      base.material.side = THREE.DoubleSide;
      base.position.y = 0.52;
      H.add(base);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const sp = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 6), gold);
        sp.position.set(Math.cos(a) * 0.21, 0.62, Math.sin(a) * 0.21);
        const gem = sphere(0.025, mat('#ff4f81', { emissive: '#550022' }), 8, 6);
        gem.position.set(Math.cos(a) * 0.225, 0.52, Math.sin(a) * 0.225);
        H.add(sp, gem);
      }
    }
  }

  playEmote(type) {
    this.emote = type;
    this.emoteT = 0;
  }

  update(dt, moving) {
    this.t += dt;
    const t = this.t;
    const walk = moving ? Math.sin(t * 11) : 0;
    this.legs[0].rotation.x = walk * 0.7;
    this.legs[1].rotation.x = -walk * 0.7;
    this.arms[0].rotation.x = -walk * 0.6;
    this.arms[1].rotation.x = walk * 0.6;
    this.arms[0].rotation.z = -0.12;
    this.arms[1].rotation.z = 0.12;
    this.rig.position.y = moving ? Math.abs(Math.sin(t * 11)) * 0.06 : Math.sin(t * 2) * 0.015;
    this.rig.rotation.y = 0;
    this.head.rotation.z = moving ? 0 : Math.sin(t * 1.3) * 0.04;
    if (this.sitting && !moving) { // 벤치에 앉기
      this.legs[0].rotation.x = this.legs[1].rotation.x = -1.45;
      this.arms[0].rotation.x = this.arms[1].rotation.x = -0.45;
      this.rig.position.y = 0.07 + Math.sin(t * 2) * 0.008;
    }

    // 눈 깜빡임 + 표정
    this.blinkIn -= dt;
    if (this.blinkIn <= 0) { this.blinkLeft = 0.13; this.blinkIn = 2.5 + Math.random() * 3.5; }
    if (this.blinkLeft > 0) this.blinkLeft -= dt;
    const happy = ['heart', 'laugh', 'dance', 'hug', 'firework'].includes(this.emote);
    this.setFace(happy ? 'happy' : this.blinkLeft > 0 ? 'blink' : 'open');

    if (this.emote) {
      this.emoteT += dt;
      const e = this.emoteT;
      if (this.emote === 'wave') {
        this.arms[1].rotation.z = 2.6;
        this.arms[1].rotation.x = Math.sin(e * 14) * 0.35;
      } else if (this.emote === 'dance') {
        this.rig.rotation.y = e * 8;
        this.rig.position.y = Math.abs(Math.sin(e * 9)) * 0.25;
        this.arms[0].rotation.z = -2.4; this.arms[1].rotation.z = 2.4;
      } else if (this.emote === 'hug') {
        this.arms[0].rotation.x = -1.4; this.arms[1].rotation.x = -1.4;
        this.arms[0].rotation.z = 0.5; this.arms[1].rotation.z = -0.5;
      } else if (this.emote === 'firework') {
        this.arms[0].rotation.z = -2.7; this.arms[1].rotation.z = 2.7;
        this.rig.position.y = Math.abs(Math.sin(e * 6)) * 0.12;
      } else if (this.emote === 'heart' || this.emote === 'laugh') {
        this.rig.position.y = Math.abs(Math.sin(e * 8)) * 0.18;
        this.head.rotation.z = Math.sin(e * 10) * 0.12;
      }
      if (e > 2.2) this.emote = null;
    }
  }
}
