// 커다란 3D 광장 + 실시간 계절/낮밤 변화
import * as THREE from 'three';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { seasonOf, hourOf, dayState, isChristmasSeason } from './season.js';

export const PLAZA_RADIUS = 58;
// 휴대폰/태블릿은 가볍게 렌더링
export const IS_MOBILE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

// ───────── 계절별 팔레트 ─────────
const PALETTE = {
  spring: {
    ground: '#9fd47f', hill: '#8cc96c', plazaTint: 0,
    skyTop: '#6fbcff', skyBottom: '#ffe3ef',
    foliage: ['#ffc1d6', '#ffd6e5', '#ffb0c8', '#fff0f5'], bare: false,
    flowers: true, particle: 'petal', sun: 1.0,
  },
  summer: {
    ground: '#5fb04e', hill: '#4f9e42', plazaTint: 0,
    skyTop: '#2f9dff', skyBottom: '#d6f0ff',
    foliage: ['#3f9a3a', '#4fae45', '#2f8a34', '#5cbc4c'], bare: false,
    flowers: true, particle: 'firefly', sun: 1.25,
  },
  autumn: {
    ground: '#b9a35c', hill: '#a68f4d', plazaTint: 0,
    skyTop: '#5ea6e6', skyBottom: '#ffe0bd',
    foliage: ['#e86a2c', '#f0a030', '#c9352b', '#f5c542'], bare: false,
    flowers: false, particle: 'leaf', sun: 0.95,
  },
  winter: {
    ground: '#f4f7fb', hill: '#e9eff7', plazaTint: 0.55,
    skyTop: '#9dbde3', skyBottom: '#eef3fa',
    foliage: ['#ffffff'], bare: true,
    flowers: false, particle: 'snow', sun: 0.8,
  },
};
const NIGHT_TOP = new THREE.Color('#070b24');
const NIGHT_BOTTOM = new THREE.Color('#1a2350');
const DUSK = new THREE.Color('#ff8a5c');

// ───────── 작은 캔버스 텍스처 ─────────
function canvasTex(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const memo = (f) => { let t = null; return () => (t ??= f()); };
const TEX = {
  heart: memo(() => canvasTex(64, (g, s) => {
    g.fillStyle = '#ffffff';
    g.translate(s / 2, s / 2 + 4);
    g.beginPath();
    g.moveTo(0, s * 0.3);
    g.bezierCurveTo(-s * 0.55, -s * 0.05, -s * 0.25, -s * 0.5, 0, -s * 0.2);
    g.bezierCurveTo(s * 0.25, -s * 0.5, s * 0.55, -s * 0.05, 0, s * 0.3);
    g.fill();
  })),
  dot: memo(() => canvasTex(64, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.4, 'rgba(255,255,255,0.8)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  })),
  petal: () => canvasTex(64, (g, s) => {
    g.translate(s / 2, s / 2); g.rotate(0.6);
    g.fillStyle = '#ffc4d8';
    g.beginPath(); g.ellipse(0, 0, s * 0.22, s * 0.36, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ff9fbe';
    g.beginPath(); g.ellipse(0, s * 0.05, s * 0.08, s * 0.2, 0, 0, Math.PI * 2); g.fill();
  }),
  leaf: () => canvasTex(64, (g, s) => {
    g.translate(s / 2, s / 2); g.rotate(-0.5);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(0, -s * 0.42);
    g.quadraticCurveTo(s * 0.34, 0, 0, s * 0.42);
    g.quadraticCurveTo(-s * 0.34, 0, 0, -s * 0.42);
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -s * 0.4); g.lineTo(0, s * 0.4); g.stroke();
  }),
};

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });

export class World {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: !IS_MOBILE, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, IS_MOBILE ? 1.5 : 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = 'label-layer';
    container.appendChild(this.labels.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog('#ffffff', 70, 230);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 600);

    this.colliders = []; // {x,z,r}
    this.seasonal = { foliage: [], branches: [], snowCaps: [], flowers: [], hills: [] };
    this.lamps = [];
    this.time = 0;
    this.fx = []; // 폭죽, 하트, 동전 같은 일회성 효과
    this.benchGroups = [];
    this.benchSeats = []; // [{bench, x, z, ry}]

    this.buildLights();
    this.buildSky();
    this.buildGround();
    this.buildFountain();
    this.buildBenchesAndLamps();
    this.buildTrees();
    this.buildHeartArch();
    this.buildFlowerBeds();
    this.buildChristmasTree();
    this.buildParticles();

    this.resize();
    addEventListener('resize', () => this.resize());
    // 모바일 주소창이 접히거나 화면이 회전할 때
    window.visualViewport?.addEventListener('resize', () => this.resize());
    this.refreshEnvironment(true);
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.renderer.setSize(w, h);
    this.labels.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ───────── 빛 ─────────
  buildLights() {
    this.hemi = new THREE.HemisphereLight('#ffffff', '#88aa77', 0.8);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#fff4e0', 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(IS_MOBILE ? 1024 : 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -40; sc.right = sc.top = 40; sc.near = 1; sc.far = 220;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun, this.sun.target);
    this.moonLight = new THREE.DirectionalLight('#9fb4ff', 0.0);
    this.moonLight.position.set(-60, 80, -40);
    this.scene.add(this.moonLight);
  }

  buildSky() {
    this.skyUniforms = {
      top: { value: new THREE.Color() },
      bottom: { value: new THREE.Color() },
    };
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(400, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: this.skyUniforms,
        vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(vP.y*1.6+0.15,0.0,1.0); gl_FragColor = vec4(mix(bottom, top, pow(h,0.8)),1.0); }',
      }),
    );
    this.scene.add(sky);
    this.skyMesh = sky;

    // 별
    const n = 900, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * Math.PI * 2, v = Math.random() * 0.45 + 0.08;
      pos.set([Math.cos(u) * Math.cos(v) * 380, Math.sin(v) * 380, Math.sin(u) * Math.cos(v) * 380], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, color: '#ffffff', transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.scene.add(this.stars);

    // 해 & 달
    this.sunDisc = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.dot(), color: '#fff3c4', fog: false, depthWrite: false }));
    this.sunDisc.scale.setScalar(60);
    this.moonDisc = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.dot(), color: '#e8eeff', fog: false, depthWrite: false }));
    this.moonDisc.scale.setScalar(30);
    this.scene.add(this.sunDisc, this.moonDisc);

    // 구름
    this.clouds = new THREE.Group();
    const cloudMat = std('#ffffff', { roughness: 1, transparent: true, opacity: 0.92 });
    this.cloudMat = cloudMat;
    for (let i = 0; i < 14; i++) {
      const c = new THREE.Group();
      for (let j = 0; j < 4; j++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(6 + Math.random() * 5, 12, 8), cloudMat);
        s.position.set(j * 7 - 10, Math.random() * 3, Math.random() * 6);
        s.scale.y = 0.55;
        c.add(s);
      }
      const a = Math.random() * Math.PI * 2, r = 120 + Math.random() * 120;
      c.position.set(Math.cos(a) * r, 70 + Math.random() * 40, Math.sin(a) * r);
      this.clouds.add(c);
    }
    this.scene.add(this.clouds);
  }

  // ───────── 바닥: 잔디 + 원형 돌 광장 ─────────
  buildGround() {
    this.groundMat = std('#9fd47f', { roughness: 1 });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(320, 64), this.groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    ground.name = 'ground';
    this.scene.add(ground);
    this.ground = ground;

    // 동심원 돌 타일
    this.plazaMats = [];
    const tones = ['#e9ded0', '#d8c9b6', '#efe6da', '#cdbca6'];
    const rings = [[0, 6], [6, 12], [12, 20], [20, 30], [30, 42], [42, PLAZA_RADIUS]];
    rings.forEach(([a, b], i) => {
      const segs = Math.max(8, Math.round(b * 1.3));
      for (let k = 0; k < segs; k++) {
        const base = new THREE.Color(tones[(i + k) % tones.length]);
        const m = std(base, { roughness: 0.95 });
        m.userData.base = base.clone();
        this.plazaMats.push(m);
        const g = new THREE.RingGeometry(a + 0.05, b - 0.05, 2, 1, (k / segs) * Math.PI * 2 + 0.004, (Math.PI * 2) / segs - 0.008);
        const mesh = new THREE.Mesh(g, m);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.y = 0.02;
        mesh.receiveShadow = true;
        mesh.name = 'ground';
        this.scene.add(mesh);
      }
    });
    // 광장 테두리
    const rim = new THREE.Mesh(new THREE.TorusGeometry(PLAZA_RADIUS, 0.35, 8, 120), std('#b9a78f'));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.1;
    rim.receiveShadow = true;
    this.scene.add(rim);

    // 멀리 보이는 언덕
    const hillMat = std('#8cc96c', { roughness: 1 });
    this.hillMat = hillMat;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + Math.random() * 0.2;
      const r = 170 + Math.random() * 60;
      const h = new THREE.Mesh(new THREE.SphereGeometry(30 + Math.random() * 30, 20, 12), hillMat);
      h.scale.y = 0.35 + Math.random() * 0.25;
      h.position.set(Math.cos(a) * r, -4, Math.sin(a) * r);
      this.scene.add(h);
    }
  }

  // ───────── 중앙 분수 ─────────
  buildFountain() {
    const stone = std('#d9d2c8', { roughness: 0.7 });
    const g = new THREE.Group();
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.6, 0.9, 40, 1, true), stone);
    basin.material.side = THREE.DoubleSide;
    basin.position.y = 0.45;
    const lip = new THREE.Mesh(new THREE.TorusGeometry(5.3, 0.3, 10, 48), stone);
    lip.rotation.x = Math.PI / 2; lip.position.y = 0.9;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(5.2, 40), stone);
    floor.rotation.x = -Math.PI / 2; floor.position.y = 0.1;
    this.waterMat = new THREE.MeshStandardMaterial({ color: '#6cc6ff', roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.85 });
    const water = new THREE.Mesh(new THREE.CircleGeometry(5.1, 40), this.waterMat);
    water.rotation.x = -Math.PI / 2; water.position.y = 0.7;
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.8, 2.6, 16), stone);
    pillar.position.y = 1.4;
    const bowl = new THREE.Mesh(new THREE.SphereGeometry(2, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), stone);
    bowl.position.y = 3.1;
    const bowlWater = new THREE.Mesh(new THREE.CircleGeometry(1.9, 24), this.waterMat);
    bowlWater.rotation.x = -Math.PI / 2; bowlWater.position.y = 2.95;
    // 분수 꼭대기 하트
    const heartShape = new THREE.Shape();
    heartShape.moveTo(0, -0.5);
    heartShape.bezierCurveTo(-0.9, 0.1, -0.5, 0.9, 0, 0.45);
    heartShape.bezierCurveTo(0.5, 0.9, 0.9, 0.1, 0, -0.5);
    const heart = new THREE.Mesh(
      new THREE.ExtrudeGeometry(heartShape, { depth: 0.3, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 3 }),
      std('#ff5d8f', { roughness: 0.35, emissive: '#5a0f25' }),
    );
    heart.position.set(0, 4.3, -0.15);
    heart.scale.setScalar(1.3);
    this.fountainHeart = heart;
    g.add(basin, lip, floor, water, pillar, bowl, bowlWater, heart);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

    // 물줄기 파티클
    const n = 260, pos = new Float32Array(n * 3);
    this.jet = { n, vel: new Float32Array(n * 3), life: new Float32Array(n) };
    const jg = new THREE.BufferGeometry();
    jg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.jetPoints = new THREE.Points(jg, new THREE.PointsMaterial({ size: 0.22, map: TEX.dot(), color: '#bfe8ff', transparent: true, depthWrite: false }));
    for (let i = 0; i < n; i++) this.jet.life[i] = Math.random() * 1.6;
    g.add(this.jetPoints);

    // 겨울: 얼음 + 눈
    this.iceCap = new THREE.Mesh(new THREE.CylinderGeometry(5.1, 5.1, 0.1, 40), std('#dff3ff', { roughness: 0.15, metalness: 0.2 }));
    this.iceCap.position.y = 0.72;
    g.add(this.iceCap);

    this.scene.add(g);
    this.colliders.push({ x: 0, z: 0, r: 6.1 });
  }

  // ───────── 벤치와 가로등 ─────────
  buildBenchesAndLamps() {
    const wood = std('#a0673d');
    const iron = std('#3b3f4a', { metalness: 0.5, roughness: 0.4 });
    const bench = () => {
      const b = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 0.18), wood);
        slat.position.set(0, 0.55, -0.22 + i * 0.22);
        b.add(slat);
      }
      for (let i = 0; i < 2; i++) {
        const back = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.16, 0.06), wood);
        back.position.set(0, 0.85 + i * 0.25, -0.38);
        b.add(back);
      }
      for (const s of [-1.1, 1.1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55, 0.6), iron);
        leg.position.set(s, 0.27, -0.05);
        b.add(leg);
      }
      b.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      return b;
    };
    this.benchSnow = [];
    const snowMat = std('#ffffff', { roughness: 1 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
      const r = 24;
      const b = bench();
      b.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      b.lookAt(0, 0, 0);
      const snow = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.08, 0.6), snowMat);
      snow.position.set(0, 0.63, 0);
      b.add(snow);
      this.benchSnow.push(snow);
      this.scene.add(b);
      this.colliders.push({ x: b.position.x, z: b.position.z, r: 1.3 });
      // 앉을 자리 2개 (분수를 바라봄)
      b.updateMatrixWorld(true);
      b.userData.bench = i;
      this.benchGroups.push(b);
      for (const sx of [-0.62, 0.62]) {
        const p = b.localToWorld(new THREE.Vector3(sx, 0, 0.08));
        this.benchSeats.push({ bench: i, x: p.x, z: p.z, ry: Math.atan2(-b.position.x, -b.position.z) });
      }
    }

    // 가로등
    this.bulbMat = std('#fff6d0', { emissive: '#ffd98a', emissiveIntensity: 0 });
    const lampLights = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = i % 2 ? 36 : 17;
      const g = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 4, 10), iron);
      pole.position.y = 2;
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 0.4, 8), iron);
      head.position.y = 4.25;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), this.bulbMat);
      bulb.position.y = 3.95;
      g.add(pole, head, bulb);
      g.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      g.traverse((o) => { if (o.isMesh && o !== bulb) o.castShadow = true; });
      this.scene.add(g);
      this.colliders.push({ x: g.position.x, z: g.position.z, r: 0.4 });
      if (i % 2 === 0 && lampLights.length < 8) {
        const pl = new THREE.PointLight('#ffcf80', 0, 16, 1.6);
        pl.position.set(g.position.x, 3.8, g.position.z);
        this.scene.add(pl);
        lampLights.push(pl);
      }
    }
    this.lampLights = lampLights;
  }

  // ───────── 나무 (계절에 따라 변함) ─────────
  buildTrees() {
    const bark = std('#7a5236');
    const snowMat = std('#ffffff', { roughness: 1 });
    this.foliageMats = [0, 1, 2, 3].map(() => std('#ffffff', { roughness: 0.9 }));
    const pineMat = std('#2f6b45', { roughness: 0.9 });

    const deciduous = (x, z, s, mi) => {
      const t = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 3, 8), bark);
      trunk.position.y = 1.5;
      t.add(trunk);
      // 가지 (겨울에 잘 보임)
      for (let i = 0; i < 5; i++) {
        const br = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.12, 2, 6), bark);
        const a = (i / 5) * Math.PI * 2;
        br.position.set(Math.cos(a) * 0.5, 3.4, Math.sin(a) * 0.5);
        br.rotation.set(Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7);
        t.add(br);
        this.seasonal.branches.push(br);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), snowMat);
        cap.scale.set(1.4, 0.5, 1.4);
        cap.position.set(Math.cos(a) * 1.0, 4.25, Math.sin(a) * 1.0);
        t.add(cap);
        this.seasonal.snowCaps.push(cap);
      }
      const blobs = [[0, 4.3, 0, 1.9], [0.9, 3.8, 0.4, 1.3], [-0.9, 3.9, -0.3, 1.4], [0.2, 5.2, -0.2, 1.3]];
      for (const [bx, by, bz, br] of blobs) {
        const f = new THREE.Mesh(new THREE.IcosahedronGeometry(br, 1), this.foliageMats[(mi + Math.round(bx)) & 3]);
        f.position.set(bx, by, bz);
        t.add(f);
        this.seasonal.foliage.push(f);
      }
      t.position.set(x, 0, z);
      t.scale.setScalar(s);
      t.rotation.y = Math.random() * Math.PI * 2;
      t.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.scene.add(t);
      this.colliders.push({ x, z, r: 0.6 * s });
    };

    const pine = (x, z, s) => {
      const t = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 1.6, 6), bark);
      trunk.position.y = 0.8;
      t.add(trunk);
      for (let i = 0; i < 3; i++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(2.2 - i * 0.55, 2.4, 9), pineMat);
        cone.position.y = 2.2 + i * 1.3;
        t.add(cone);
        const snow = new THREE.Mesh(new THREE.ConeGeometry(1.1 - i * 0.28, 1.0, 9), snowMat);
        snow.position.y = 2.95 + i * 1.3;
        t.add(snow);
        this.seasonal.snowCaps.push(snow);
      }
      t.position.set(x, 0, z);
      t.scale.setScalar(s);
      t.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
      this.scene.add(t);
    };

    // 광장 안쪽 가로수 링
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      deciduous(Math.cos(a) * 48, Math.sin(a) * 48, 1 + Math.random() * 0.25, i);
    }
    // 광장 바깥 숲
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 66 + Math.random() * 70;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.random() < 0.45) pine(x, z, 1 + Math.random() * 0.8);
      else deciduous(x, z, 1.1 + Math.random() * 0.6, i);
    }
  }

  // ───────── 하트 아치 포토존 ─────────
  buildHeartArch() {
    const g = new THREE.Group();
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.6, 0, 0), new THREE.Vector3(-2.8, 3.2, 0), new THREE.Vector3(-1.6, 5.2, 0),
      new THREE.Vector3(0, 4.3, 0), new THREE.Vector3(1.6, 5.2, 0), new THREE.Vector3(2.8, 3.2, 0), new THREE.Vector3(2.6, 0, 0),
    ]);
    this.archMat = std('#ff7aa2', { emissive: '#ff2f6d', emissiveIntensity: 0.15, roughness: 0.5 });
    const arch = new THREE.Mesh(new THREE.TubeGeometry(curve, 80, 0.22, 10), this.archMat);
    g.add(arch);
    // 꽃 장식 / 겨울엔 전구
    this.archBulbs = [];
    for (let i = 0; i <= 26; i++) {
      const p = curve.getPoint(i / 26);
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6),
        std(['#ffffff', '#ffd1e1', '#ffe48a'][i % 3], { emissive: '#ffcc88', emissiveIntensity: 0 }));
      b.position.copy(p).add(new THREE.Vector3(0, 0, 0.18));
      g.add(b);
      this.archBulbs.push(b);
    }
    const sign = this.textSprite('💕 LOVE ZONE 💕', '#ff4f81');
    sign.position.set(0, 6.3, 0);
    sign.scale.set(6, 1.1, 1);
    g.add(sign);
    g.position.set(0, 0, 40);
    g.lookAt(0, 0, 0);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.scene.add(g);
    this.colliders.push({ x: g.position.x - 2.6, z: g.position.z, r: 0.4 }, { x: g.position.x + 2.6, z: g.position.z, r: 0.4 });
  }

  textSprite(text, color) {
    const tex = canvasTex(512, () => {});
    const c = tex.image;
    c.height = 96;
    const g = c.getContext('2d');
    g.font = 'bold 54px "Jua", "Apple SD Gothic Neo", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 10; g.strokeStyle = '#ffffff';
    g.strokeText(text, 256, 50);
    g.fillStyle = color; g.fillText(text, 256, 50);
    tex.needsUpdate = true;
    return new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  }

  // ───────── 꽃밭 ─────────
  buildFlowerBeds() {
    const colors = ['#ff6b9a', '#ffd23f', '#ffffff', '#b28dff', '#ff8c42'];
    const stem = std('#3d8b3d');
    const mats = colors.map((c) => std(c));
    const petalGeo = new THREE.SphereGeometry(0.16, 8, 6);
    const stemGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.5, 4);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const cx = Math.cos(a) * 30, cz = Math.sin(a) * 30;
      const bed = new THREE.Group();
      const soil = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.8, 0.35, 24), std('#6b4a32'));
      soil.position.y = 0.17;
      soil.receiveShadow = true;
      bed.add(soil);
      const flowers = new THREE.Group();
      for (let k = 0; k < 28; k++) {
        const r = Math.random() * 2.3, t = Math.random() * Math.PI * 2;
        const s = new THREE.Mesh(stemGeo, stem);
        s.position.set(Math.cos(t) * r, 0.55, Math.sin(t) * r);
        const p = new THREE.Mesh(petalGeo, mats[(k + i) % mats.length]);
        p.position.set(Math.cos(t) * r, 0.82, Math.sin(t) * r);
        flowers.add(s, p);
      }
      bed.add(flowers);
      this.seasonal.flowers.push(flowers);
      const snow = new THREE.Mesh(new THREE.SphereGeometry(2.5, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), std('#ffffff', { roughness: 1 }));
      snow.scale.y = 0.25; snow.position.y = 0.3;
      bed.add(snow);
      this.seasonal.snowCaps.push(snow);
      bed.position.set(cx, 0, cz);
      this.scene.add(bed);
      this.colliders.push({ x: cx, z: cz, r: 2.9 });
    }
  }

  // ───────── 크리스마스 트리 (12월/겨울) ─────────
  buildChristmasTree() {
    const g = new THREE.Group();
    const green = std('#1f6b3a');
    for (let i = 0; i < 4; i++) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(4 - i * 0.85, 3.4, 14), green);
      c.position.y = 2.2 + i * 2.1;
      c.castShadow = true;
      g.add(c);
    }
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 1.4, 10), std('#6b4423'));
    trunk.position.y = 0.7;
    g.add(trunk);
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.7), std('#ffd84a', { emissive: '#ffbb00', emissiveIntensity: 1, metalness: 0.5 }));
    star.position.y = 10.6;
    g.add(star);
    this.xmasStar = star;
    this.xmasBulbs = [];
    const bulbColors = ['#ff3b3b', '#ffd84a', '#4ab8ff', '#ff7ad9', '#7dff7a'];
    for (let i = 0; i < 70; i++) {
      const h = Math.random();
      const y = 1.2 + h * 8.6;
      const r = (1 - h) * 3.7 + 0.3;
      const a = i * 2.4;
      const col = bulbColors[i % bulbColors.length];
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), std(col, { emissive: col, emissiveIntensity: 0.8 }));
      b.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      g.add(b);
      this.xmasBulbs.push(b);
    }
    // 선물 상자
    const gifts = [['#ff4f6d', '#ffe14a'], ['#4a8bff', '#ffffff'], ['#7bd66b', '#ff4f6d']];
    gifts.forEach(([c1, c2], i) => {
      const box = new THREE.Mesh(new THREE.BoxGeometry(1, 0.9, 1), std(c1));
      const a = i * 2.1;
      box.position.set(Math.cos(a) * 2.6, 0.45, Math.sin(a) * 2.6);
      box.rotation.y = a;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.92, 0.18), std(c2));
      rib.position.copy(box.position); rib.rotation.y = a;
      box.castShadow = true;
      g.add(box, rib);
    });
    g.position.set(0, 0, -40);
    this.xmasTree = g;
    this.xmasLight = new THREE.PointLight('#ffcc88', 0, 22, 1.5);
    this.xmasLight.position.set(0, 6, -36);
    this.scene.add(g, this.xmasLight);
    this.xmasCollider = { x: 0, z: -40, r: 4.3 };
  }

  // ───────── 날리는 파티클 (꽃잎/반딧불/낙엽/눈) ─────────
  buildParticles() {
    const n = IS_MOBILE ? 600 : 1400;
    const g = new THREE.BufferGeometry();
    this.pData = { n, pos: new Float32Array(n * 3), seed: new Float32Array(n), area: 70 };
    for (let i = 0; i < n; i++) {
      this.pData.pos.set([(Math.random() - 0.5) * 140, Math.random() * 30, (Math.random() - 0.5) * 140], i * 3);
      this.pData.seed[i] = Math.random() * 100;
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pData.pos, 3));
    this.pMat = new THREE.PointsMaterial({ size: 0.4, transparent: true, depthWrite: false, map: TEX.dot() });
    this.particles = new THREE.Points(g, this.pMat);
    this.particles.frustumCulled = false;
    this.scene.add(this.particles);
    this.ptex = { dot: this.pMat.map, petal: TEX.petal(), leaf: TEX.leaf() };
  }

  // ───────── 계절 적용 ─────────
  applySeason(season) {
    if (this.season === season) return;
    this.season = season;
    const P = PALETTE[season];
    this.groundMat.color.set(P.ground);
    this.hillMat.color.set(P.hill);
    this.foliageMats.forEach((m, i) => m.color.set(P.foliage[i % P.foliage.length]));
    const winter = season === 'winter';
    this.seasonal.foliage.forEach((f) => { f.visible = !P.bare; });
    this.seasonal.snowCaps.forEach((s) => { s.visible = winter; });
    this.benchSnow.forEach((s) => { s.visible = winter; });
    this.seasonal.flowers.forEach((f) => { f.visible = P.flowers; });
    const white = new THREE.Color('#f7f9fc');
    this.plazaMats.forEach((m) => m.color.copy(m.userData.base).lerp(white, P.plazaTint));

    // 분수: 겨울엔 얼어붙음
    this.iceCap.visible = winter;
    this.jetPoints.visible = !winter;

    // 파티클 종류
    const kind = P.particle;
    this.pKind = kind;
    if (kind === 'snow') { this.pMat.map = this.ptex.dot; this.pMat.size = 0.35; this.pMat.color.set('#ffffff'); }
    if (kind === 'petal') { this.pMat.map = this.ptex.petal; this.pMat.size = 0.45; this.pMat.color.set('#ffffff'); }
    if (kind === 'leaf') { this.pMat.map = this.ptex.leaf; this.pMat.size = 0.6; this.pMat.color.set('#f08a2c'); }
    if (kind === 'firefly') { this.pMat.map = this.ptex.dot; this.pMat.size = 0.35; this.pMat.color.set('#fff27a'); }
    this.pMat.needsUpdate = true;
  }

  applyChristmas(on) {
    this.xmasTree.visible = on;
    const i = this.colliders.indexOf(this.xmasCollider);
    if (on && i < 0) this.colliders.push(this.xmasCollider);
    if (!on && i >= 0) this.colliders.splice(i, 1);
  }

  /** 현재 시각 기준으로 하늘/빛/계절을 갱신 (주기적으로 호출) */
  refreshEnvironment(force = false) {
    const now = new Date();
    const season = seasonOf(now);
    if (force) this.season = null;
    this.applySeason(season);
    this.applyChristmas(isChristmasSeason(now));

    const P = PALETTE[season];
    const ds = dayState(season, hourOf(now));
    this.dayState = ds;
    this.isNight = ds.daylight < 0.45;
    const top = new THREE.Color(P.skyTop).lerp(NIGHT_TOP, 1 - ds.daylight);
    const bottom = new THREE.Color(P.skyBottom).lerp(NIGHT_BOTTOM, 1 - ds.daylight).lerp(DUSK, ds.dusk * 0.55);
    this.skyUniforms.top.value.copy(top);
    this.skyUniforms.bottom.value.copy(bottom);
    this.scene.fog.color.copy(bottom);

    // 해 위치
    const a = Math.min(Math.PI, Math.max(0, ds.sunAngle));
    const sunDir = new THREE.Vector3(Math.cos(a) * 0.8, Math.sin(a) * 0.9 + 0.08, -0.45).normalize();
    this.sunDir = sunDir;
    this.sunDisc.position.copy(sunDir).multiplyScalar(330);
    this.sunDisc.material.color.set(ds.dusk > 0.3 ? '#ffb070' : '#fff3c4');
    this.sunDisc.visible = ds.daylight > 0.05;
    this.moonDisc.position.copy(sunDir).multiplyScalar(-330).setY(160);
    this.moonDisc.visible = ds.daylight < 0.5;

    this.sun.intensity = 2.3 * P.sun * ds.daylight;
    this.sun.color.set(ds.dusk > 0.3 ? '#ffb27a' : '#fff4e0');
    this.moonLight.intensity = 0.45 * (1 - ds.daylight);
    this.hemi.intensity = 0.35 + 0.6 * ds.daylight;
    this.hemi.color.copy(top).lerp(new THREE.Color('#ffffff'), 0.5);
    this.hemi.groundColor.set(P.ground).multiplyScalar(0.6);
    this.stars.material.opacity = Math.max(0, 1 - ds.daylight * 1.6);
    this.cloudMat.color.set('#ffffff').lerp(new THREE.Color('#3a4266'), 1 - ds.daylight).lerp(DUSK, ds.dusk * 0.3);
    this.renderer.toneMappingExposure = 0.85 + 0.25 * ds.daylight;

    const night = 1 - ds.daylight;
    const lampOn = night > 0.35 ? Math.min(1, (night - 0.35) * 2.5) : 0;
    this.bulbMat.emissiveIntensity = lampOn * 2.2;
    this.lampLights.forEach((l) => { l.intensity = lampOn * 28; });
    this.archMat.emissiveIntensity = 0.15 + lampOn * 0.6;
    this.archBulbs.forEach((b) => { b.material.emissiveIntensity = lampOn * 1.5 + (this.season === 'winter' ? 0.4 : 0); });
    this.xmasLight.intensity = this.xmasTree.visible ? 6 + lampOn * 30 : 0;
    this.lampOn = lampOn;

    // 여름 반딧불은 밤에만, 낮에는 꽃가루 정도로
    if (this.pKind === 'firefly') this.pMat.opacity = 0.25 + 0.75 * night;
    else this.pMat.opacity = 0.95;
  }

  /** 매 프레임 */
  update(dt, focus) {
    this.time += dt;
    const t = this.time;

    // 그림자 카메라가 플레이어를 따라가도록
    if (focus && this.sunDir) {
      this.sun.target.position.set(focus.x, 0, focus.z);
      this.sun.position.set(focus.x + this.sunDir.x * 90, Math.max(12, this.sunDir.y * 90), focus.z + this.sunDir.z * 90);
    }

    this.clouds.rotation.y += dt * 0.004;
    this.fountainHeart.rotation.y += dt * 0.8;

    // 분수 물줄기
    if (this.jetPoints.visible) {
      const pos = this.jetPoints.geometry.attributes.position.array;
      const { vel, life, n } = this.jet;
      for (let i = 0; i < n; i++) {
        life[i] -= dt;
        if (life[i] <= 0) {
          const a = Math.random() * Math.PI * 2, s = 0.6 + Math.random() * 0.8;
          pos[i * 3] = 0; pos[i * 3 + 1] = 4.8; pos[i * 3 + 2] = 0;
          vel[i * 3] = Math.cos(a) * s; vel[i * 3 + 1] = 3 + Math.random() * 1.5; vel[i * 3 + 2] = Math.sin(a) * s;
          life[i] = 1.6;
        }
        vel[i * 3 + 1] -= 9.8 * dt;
        pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        if (pos[i * 3 + 1] < 0.7) life[i] = 0;
      }
      this.jetPoints.geometry.attributes.position.needsUpdate = true;
    }

    // 크리스마스 전구 반짝임
    if (this.xmasTree.visible) {
      this.xmasStar.rotation.y += dt;
      this.xmasBulbs.forEach((b, i) => { b.material.emissiveIntensity = 0.4 + (Math.sin(t * 3 + i) > 0.3 ? 1.6 : 0); });
    }

    // 계절 파티클
    const { pos, seed, n, area } = this.pData;
    const cx = focus?.x ?? 0, cz = focus?.z ?? 0;
    const k = this.pKind;
    for (let i = 0; i < n; i++) {
      const j = i * 3, s = seed[i];
      if (k === 'snow') {
        pos[j + 1] -= dt * (1.2 + (s % 1));
        pos[j] += Math.sin(t * 0.7 + s) * dt * 0.5;
        pos[j + 2] += Math.cos(t * 0.5 + s) * dt * 0.4;
      } else if (k === 'petal' || k === 'leaf') {
        pos[j + 1] -= dt * (k === 'leaf' ? 1.3 : 0.8) * (0.6 + (s % 1));
        pos[j] += (Math.sin(t * 1.3 + s) * 1.2 + 0.6) * dt;
        pos[j + 2] += Math.cos(t * 0.9 + s * 2) * dt;
      } else {
        // 반딧불: 낮게 둥둥
        pos[j] += Math.sin(t * 0.8 + s) * dt * 0.8;
        pos[j + 1] = 0.6 + (s % 3) + Math.sin(t * 1.5 + s) * 0.6;
        pos[j + 2] += Math.cos(t * 0.7 + s * 1.3) * dt * 0.8;
      }
      // 플레이어 주변 영역에서 순환
      if (pos[j + 1] < 0) { pos[j + 1] = 25 + Math.random() * 5; }
      if (pos[j] - cx > area) pos[j] -= area * 2; else if (pos[j] - cx < -area) pos[j] += area * 2;
      if (pos[j + 2] - cz > area) pos[j + 2] -= area * 2; else if (pos[j + 2] - cz < -area) pos[j + 2] += area * 2;
    }
    this.particles.geometry.attributes.position.needsUpdate = true;

    // 일회성 효과
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.t += dt;
      if (f.update(dt, f.t) === false || f.t > f.life) {
        this.scene.remove(f.obj);
        f.obj.traverse?.((o) => { o.geometry?.dispose(); if (o.material && !o.material.userData.shared) o.material.dispose(); });
        this.fx.splice(i, 1);
      }
    }
  }

  addFx(obj, life, update) {
    this.scene.add(obj);
    this.fx.push({ obj, life, update, t: 0 });
  }

  /** 🎆 폭죽 (두 번 연속으로 터짐) */
  spawnFirework(x, z) {
    const burst = (delay, ox, oz, hue) => {
      const n = IS_MOBILE ? 70 : 130;
      const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), vel = new Float32Array(n * 3);
      const c = new THREE.Color();
      for (let i = 0; i < n; i++) {
        const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, s = 3 + Math.random() * 1.2;
        const r = Math.sqrt(1 - u * u);
        vel.set([Math.cos(th) * r * s, u * s, Math.sin(th) * r * s], i * 3);
        c.setHSL((hue + Math.random() * 0.12) % 1, 1, this.isNight ? 0.65 : 0.55);
        col.set([c.r, c.g, c.b], i * 3);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      // 낮에는 일반 블렌딩(색이 하얗게 날아가지 않게), 밤에는 빛나게
      const night = this.isNight;
      const mat = new THREE.PointsMaterial({ size: night ? 0.6 : 0.5, map: TEX.dot(), vertexColors: true, transparent: true, depthWrite: false, blending: night ? THREE.AdditiveBlending : THREE.NormalBlending });
      const pts = new THREE.Points(geo, mat);
      pts.position.set(x + ox, 4.6 + Math.random() * 1.2, z + oz);
      pts.visible = false;
      pts.frustumCulled = false;
      // 올라가는 불꽃 꼬리
      const trail = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: '#fff3c4' }));
      const y0 = 1.5;
      const group = new THREE.Group();
      group.add(pts, trail);
      this.addFx(group, delay + 2.2, (dt, t) => {
        if (t < delay) {
          const k = Math.min(1, t / delay);
          trail.position.set(x + ox, y0 + (pts.position.y - y0) * (1 - (1 - k) * (1 - k)), z + oz);
          return;
        }
        trail.visible = false;
        pts.visible = true;
        const a = geo.attributes.position.array;
        for (let i = 0; i < n; i++) {
          vel[i * 3 + 1] -= 3 * dt;
          vel[i * 3] *= 0.985; vel[i * 3 + 1] *= 0.985; vel[i * 3 + 2] *= 0.985;
          a[i * 3] += vel[i * 3] * dt; a[i * 3 + 1] += vel[i * 3 + 1] * dt; a[i * 3 + 2] += vel[i * 3 + 2] * dt;
        }
        geo.attributes.position.needsUpdate = true;
        mat.opacity = Math.max(0, 1 - (t - delay) / 2.2);
      });
    };
    const hue = Math.random();
    burst(0.55, 0, 0, hue);
    burst(1.0, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (hue + 0.35) % 1);
  }

  /** 💕 떠오르는 하트 하나 */
  spawnHeart(x, y, z, color = '#ff5d8f', scale = 0.45) {
    const mat = new THREE.SpriteMaterial({ map: TEX.heart(), color, transparent: true, depthWrite: false });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4);
    sp.scale.setScalar(scale);
    const ph = Math.random() * 6;
    this.addFx(sp, 1.8, (dt, t) => {
      sp.position.y += dt * 0.9;
      sp.position.x += Math.sin(t * 4 + ph) * dt * 0.3;
      sp.scale.setScalar(scale * Math.min(1, t * 4));
      mat.opacity = 1 - Math.max(0, (t - 1.1) / 0.7);
    });
  }

  /** ✨ 반짝이 터짐 (하트 주울 때, 동전 퐁당) */
  spawnSparkle(x, y, z, color = '#ffd84d', n = 24) {
    const pos = new Float32Array(n * 3), vel = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 1 + Math.random() * 2;
      vel.set([Math.cos(a) * s, 2 + Math.random() * 2.5, Math.sin(a) * s], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ size: 0.3, map: TEX.dot(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const pts = new THREE.Points(geo, mat);
    pts.position.set(x, y, z);
    pts.frustumCulled = false;
    this.addFx(pts, 1, (dt, t) => {
      const a = geo.attributes.position.array;
      for (let i = 0; i < n * 3; i += 3) {
        vel[i + 1] -= 6 * dt;
        a[i] += vel[i] * dt; a[i + 1] += vel[i + 1] * dt; a[i + 2] += vel[i + 2] * dt;
      }
      geo.attributes.position.needsUpdate = true;
      mat.opacity = 1 - t;
    });
  }

  /** 🪙 동전을 분수에 던지기 → 끝나면 onDone */
  tossCoin(from, onDone) {
    const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 20),
      new THREE.MeshStandardMaterial({ color: '#ffcf3f', metalness: 0.8, roughness: 0.25, emissive: '#4a3500' }));
    const start = new THREE.Vector3(from.x, 1.4, from.z);
    const ang = Math.random() * Math.PI * 2;
    const end = new THREE.Vector3(Math.cos(ang) * 2.8, 0.75, Math.sin(ang) * 2.8);
    const dur = 1.1;
    this.addFx(coin, dur, (dt, t) => {
      const k = Math.min(1, t / dur);
      coin.position.lerpVectors(start, end, k);
      coin.position.y += Math.sin(k * Math.PI) * 3.5;
      coin.rotation.x += dt * 14;
      if (k >= 1) {
        this.spawnSparkle(end.x, 0.8, end.z, '#bfe8ff', 30);
        this.spawnSparkle(end.x, 0.9, end.z, '#ffd84d', 12);
        onDone?.();
        return false;
      }
    });
  }

  /** 💗 황금 하트 메쉬 (재사용 지오메트리) */
  makeGoldHeart() {
    if (!this.goldHeartGeo) {
      const sh = new THREE.Shape();
      sh.moveTo(0, -0.5);
      sh.bezierCurveTo(-0.9, 0.1, -0.5, 0.9, 0, 0.45);
      sh.bezierCurveTo(0.5, 0.9, 0.9, 0.1, 0, -0.5);
      this.goldHeartGeo = new THREE.ExtrudeGeometry(sh, { depth: 0.2, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2 });
      this.goldHeartGeo.center();
      this.goldHeartMat = new THREE.MeshStandardMaterial({ color: '#ffc93c', metalness: 0.6, roughness: 0.25, emissive: '#ff7a00', emissiveIntensity: 0.45 });
      this.goldHeartMat.userData.shared = true;
    }
    const m = new THREE.Mesh(this.goldHeartGeo, this.goldHeartMat);
    m.scale.setScalar(0.55);
    m.castShadow = true;
    return m;
  }

  /** 위치가 충돌체/광장 밖이 아닌지 */
  isFree(x, z, margin = 0.8) {
    if (Math.hypot(x, z) > PLAZA_RADIUS - 4) return false;
    return !this.colliders.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + margin);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  }

  /** 원형 충돌체를 피해 위치 보정 */
  resolveCollision(p, radius = 0.45) {
    for (const c of this.colliders) {
      const dx = p.x - c.x, dz = p.z - c.z;
      const d = Math.hypot(dx, dz), min = c.r + radius;
      if (d < min && d > 0.0001) { p.x = c.x + (dx / d) * min; p.z = c.z + (dz / d) * min; }
    }
    const d = Math.hypot(p.x, p.z);
    if (d > PLAZA_RADIUS - 0.6) { p.x *= (PLAZA_RADIUS - 0.6) / d; p.z *= (PLAZA_RADIUS - 0.6) / d; }
    return p;
  }
}
