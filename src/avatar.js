// 귀여운 2등신 캐릭터를 기본 도형으로 조립
import * as THREE from 'three';

export const DEFAULT_LOOK = {
  gender: 'F',
  skin: '#ffd9c2',
  hair_style: 'long',
  hair_color: '#5a3825',
  top_color: '#ff8fb1',
  bottom_color: '#5b6ee1',
  accessory: 'ribbon',
};

const mat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0, ...opts });
const capsule = (r, len, m) => new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 12), m);
const sphere = (r, m, ws = 20, hs = 16) => new THREE.Mesh(new THREE.SphereGeometry(r, ws, hs), m);

function shade(hex, f) {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, f);
  return c;
}

export class Avatar {
  constructor(look = DEFAULT_LOOK) {
    this.group = new THREE.Group();
    this.rig = new THREE.Group(); // 애니메이션용 (점프/회전)
    this.group.add(this.rig);
    this.t = Math.random() * 10;
    this.emote = null;
    this.emoteT = 0;
    this.build(look);
  }

  dispose() {
    this.rig.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
  }

  build(look) {
    this.dispose();
    this.rig.clear();
    this.look = { ...DEFAULT_LOOK, ...look };
    const L = this.look;
    const skin = mat(L.skin);
    const top = mat(L.top_color);
    const bottom = mat(L.bottom_color);
    const hair = mat(L.hair_color, { roughness: 0.55 });
    const dark = mat('#2b2130', { roughness: 0.3 });
    const shoe = mat(shade(L.bottom_color, -0.25));

    // 다리
    const legGap = 0.13;
    this.legs = [-1, 1].map((s) => {
      const pivot = new THREE.Group();
      pivot.position.set(s * legGap, 0.52, 0);
      const legMat = L.gender === 'F' ? skin : bottom;
      const leg = capsule(0.1, 0.3, legMat);
      leg.position.y = -0.24;
      const foot = sphere(0.12, shoe);
      foot.scale.set(1, 0.6, 1.4);
      foot.position.set(0, -0.44, 0.04);
      pivot.add(leg, foot);
      this.rig.add(pivot);
      return pivot;
    });

    // 몸통
    const body = capsule(0.3, 0.38, top);
    body.position.y = 0.92;
    body.scale.set(1, 1, 0.82);
    this.rig.add(body);
    if (L.gender === 'F') {
      const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.44, 0.42, 20, 1, true), bottom);
      skirt.material.side = THREE.DoubleSide;
      skirt.position.y = 0.62;
      this.rig.add(skirt);
    } else {
      const pants = capsule(0.31, 0.12, bottom);
      pants.position.y = 0.62;
      pants.scale.set(1, 0.8, 0.84);
      this.rig.add(pants);
    }

    // 팔
    this.arms = [-1, 1].map((s) => {
      const pivot = new THREE.Group();
      pivot.position.set(s * 0.36, 1.14, 0);
      const arm = capsule(0.085, 0.36, top);
      arm.position.y = -0.24;
      const hand = sphere(0.09, skin);
      hand.position.y = -0.46;
      pivot.add(arm, hand);
      pivot.rotation.z = s * 0.12;
      this.rig.add(pivot);
      return pivot;
    });

    // 머리
    this.head = new THREE.Group();
    this.head.position.y = 1.62;
    this.rig.add(this.head);
    const face = sphere(0.46, skin, 28, 22);
    this.head.add(face);
    for (const s of [-1, 1]) {
      const eye = sphere(0.055, dark, 12, 10);
      eye.scale.set(1, 1.35, 0.6);
      eye.position.set(s * 0.16, 0.0, 0.42);
      const shine = sphere(0.018, mat('#ffffff', { emissive: '#ffffff' }), 8, 6);
      shine.position.set(s * 0.16 + 0.015, 0.03, 0.45);
      const blush = new THREE.Mesh(new THREE.CircleGeometry(0.06, 16), mat('#ff8fa3', { transparent: true, opacity: 0.55 }));
      blush.position.set(s * 0.27, -0.1, 0.375);
      blush.rotation.y = s * 0.55;
      this.head.add(eye, shine, blush);
    }
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 12, Math.PI), mat('#a8414f'));
    mouth.position.set(0, -0.13, 0.43);
    mouth.rotation.z = Math.PI;
    this.head.add(mouth);

    this.buildHair(L.hair_style, hair);
    this.buildAccessory(L.accessory);

    this.rig.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  }

  buildHair(style, hair) {
    const H = this.head;
    // 기본 앞머리/윗머리 캡
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.49, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.55), hair);
    cap.rotation.x = -0.32;
    cap.position.set(0, 0.03, -0.02);
    H.add(cap);
    const back = new THREE.Mesh(new THREE.SphereGeometry(0.485, 24, 16, Math.PI * 0.15, Math.PI * 1.7, 0.4, Math.PI * 0.45), hair);
    back.rotation.y = Math.PI;
    H.add(back);

    if (style === 'long') {
      const fall = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 0.55, 6, 16), hair);
      fall.scale.set(1.15, 1, 0.55);
      fall.position.set(0, -0.42, -0.2);
      H.add(fall);
    } else if (style === 'bob') {
      const bob = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.54, 0.42, 24, 1, true, Math.PI * 0.72, Math.PI * 1.56), hair);
      bob.material.side = THREE.DoubleSide;
      bob.position.set(0, -0.12, 0);
      H.add(bob);
    } else if (style === 'twin') {
      for (const s of [-1, 1]) {
        const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.38, 6, 12), hair);
        tail.position.set(s * 0.55, -0.22, -0.08);
        tail.rotation.z = s * 0.25;
        const tie = sphere(0.07, mat('#ff5d8f'));
        tie.position.set(s * 0.48, 0.05, -0.08);
        H.add(tail, tie);
      }
    } else if (style === 'bun') {
      const bun = sphere(0.2, hair);
      bun.position.set(0, 0.48, -0.16);
      H.add(bun);
    } else if (style === 'spiky') {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.3, 8), hair);
        spike.position.set(Math.cos(a) * 0.25, 0.42, Math.sin(a) * 0.25 - 0.05);
        spike.rotation.set(Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6);
        H.add(spike);
      }
    }
    // short 는 캡만
  }

  buildAccessory(acc) {
    const H = this.head;
    if (acc === 'cap') {
      const m = mat(shade(this.look.top_color, -0.1));
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.51, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), m);
      dome.position.y = 0.08;
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.03, 24, 1, false, -Math.PI / 2, Math.PI), m);
      brim.position.set(0, 0.1, 0.42);
      brim.scale.z = 1.2;
      H.add(dome, brim);
    } else if (acc === 'beanie') {
      const m = mat('#e85d75');
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.51, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), m);
      dome.position.y = 0.1;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.49, 0.06, 8, 28), mat('#ffffff'));
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.12;
      const pom = sphere(0.11, mat('#ffffff'));
      pom.position.y = 0.66;
      H.add(dome, rim, pom);
    } else if (acc === 'ribbon') {
      const m = mat('#ff4f81');
      for (const s of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.22, 12), m);
        wing.rotation.z = s * Math.PI / 2;
        wing.position.set(0.26 + s * 0.12, 0.42, 0.05);
        H.add(wing);
      }
      const knot = sphere(0.055, m);
      knot.position.set(0.26, 0.42, 0.05);
      H.add(knot);
    } else if (acc === 'glasses') {
      const m = mat('#222222', { metalness: 0.4, roughness: 0.3 });
      for (const s of [-1, 1]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.015, 8, 20), m);
        ring.position.set(s * 0.16, 0.0, 0.46);
        H.add(ring);
      }
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.02), m);
      bridge.position.set(0, 0.02, 0.47);
      H.add(bridge);
    } else if (acc === 'flower') {
      const g = new THREE.Group();
      for (let i = 0; i < 5; i++) {
        const p = sphere(0.06, mat('#ffd1e1'));
        const a = (i / 5) * Math.PI * 2;
        p.position.set(Math.cos(a) * 0.07, Math.sin(a) * 0.07, 0);
        g.add(p);
      }
      const c = sphere(0.045, mat('#ffcc33'));
      g.add(c);
      g.position.set(-0.38, 0.25, 0.2);
      g.rotation.y = -0.9;
      H.add(g);
    } else if (acc === 'crown') {
      const gold = mat('#ffcf3f', { metalness: 0.7, roughness: 0.25, emissive: '#3a2a00' });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.1, 20, 1, true), gold);
      base.material.side = THREE.DoubleSide;
      base.position.y = 0.5;
      H.add(base);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const sp = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 6), gold);
        sp.position.set(Math.cos(a) * 0.21, 0.6, Math.sin(a) * 0.21);
        H.add(sp);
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
      } else if (this.emote === 'heart' || this.emote === 'laugh') {
        this.rig.position.y = Math.abs(Math.sin(e * 8)) * 0.18;
        this.head.rotation.z = Math.sin(e * 10) * 0.12;
      }
      if (e > 2.2) this.emote = null;
    }
  }
}
