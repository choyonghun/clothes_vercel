import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { BodyGeometry, lerp, smoothstep } from "../fit/geometry";
import { ArmModel, SideArmModel } from "./bodyShapes";
import { Solid } from "./garmentShapes";
import { range } from "./path";

// 3D 핏 보기. 마네킹과 옷을 2D 그림과 같은 함수(정면 폭 = 2D 정면 외곽선, 앞뒤 두께 = 2D 측면 외곽선)로
// 높이마다 타원 단면을 쌓아 만듦 → 2D에서 맞는 옷은 3D에서도 맞고, 작은 옷은 몸이 옷 밖으로 드러나 "끼는 곳"이 보임.
// 좌표: cm, y = 위, z = 앞(+), x = 마네킹의 왼쪽(+, 화면 기준 오른쪽)

export interface Fit3DLayer { key: string; color: string; solid: Solid }
export interface Fit3DProps { g: BodyGeometry; arm: ArmModel; sArm: SideArmModel; layers: Fit3DLayer[] }

const SEG = 56;               // 단면 둘레 분할 수
const SKIN = "#e8d3c3";
type Fn = (v: number) => number;
type Ring = THREE.Vector3[];

const angles = Array.from({ length: SEG }, (_, k) => (k / SEG) * Math.PI * 2);

/** 높이 y의 타원 단면. 중심 (cx, cz), 정면 반폭 hw, 중심에서 앞 f / 뒤 b 까지 거리 */
const ellipse = (y: number, cx: number, cz: number, hw: number, f: number, b: number): Ring =>
  angles.map((t) => { const s = Math.sin(t); return new THREE.Vector3(cx + hw * Math.cos(t), y, cz + (s >= 0 ? f : b) * s); });

/** 이웃한 단면들을 이어 겉면을 만듦. colors가 있으면 단면마다 색을 칠함 (끼는 곳 빨간색) */
function loft(rings: Ring[], colors?: THREE.Color[]): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], col: number[] = [];
  rings.forEach((r, i) => {
    for (const v of r) {
      pos.push(v.x, v.y, v.z);
      if (colors) col.push(colors[i].r, colors[i].g, colors[i].b);
    }
  });
  for (let i = 0; i < rings.length - 1; i++) {
    for (let k = 0; k < SEG; k++) {
      const a = i * SEG + k, b = i * SEG + ((k + 1) % SEG), c = a + SEG, d = b + SEG;
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  if (colors) geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

const mirror = (rings: Ring[]): Ring[] => rings.map((r) => r.map((v) => new THREE.Vector3(-v.x, v.y, v.z)));
const pos = (v: number) => Math.max(0.05, v);

/** 몸통형: y0~y1 사이 단면 (정면 반폭 half, 앞 front(+), 뒤 back(−)) */
const trunkRings = (y0: number, y1: number, half: Fn, front: Fn, back: Fn): Ring[] =>
  range(y0, y1, 0.6).map((y) => ellipse(y, 0, 0, pos(half(y)), pos(front(y)), pos(-back(y))));

/** 다리형(오른쪽): 바깥 x outer, 안쪽 x inner, 앞 front, 뒤 back */
const legRings = (y0: number, y1: number, outer: Fn, inner: Fn, front: Fn, back: Fn): Ring[] =>
  range(y0, y1, 0.8).map((y) => {
    const o = outer(y), i = inner(y), f = front(y), b = back(y);
    return ellipse(y, (o + i) / 2, (f + b) / 2, pos((o - i) / 2), pos((f - b) / 2), pos((f - b) / 2));
  });

/** 팔·소매(오른쪽): 정면 팔 중심선(x, y) + 측면 팔 중심선(앞뒤 z)을 따라 바깥·안쪽·앞·뒤 두께가 변하는 관 */
function limbRings(arm: ArmModel, sArm: SideArmModel, s0: number, s1: number, rOut: Fn, rIn: Fn, rFront: Fn, rBack: Fn): Ring[] {
  return range(s0, s1, 0.8).map((s) => {
    const { p, dir } = arm.limb.at(s);
    const n: [number, number] = [-dir[1], dir[0]];          // 정면에서 진행 방향의 바깥쪽 법선
    const z = sArm.limb.at(s).p[0];
    const ro = rOut(s), ri = rIn(s), rf = rFront(s), rb = rBack(s);
    const c = (ro - ri) / 2, w = (ro + ri) / 2;
    return angles.map((t) => {
      const sn = Math.sin(t), k = c + w * Math.cos(t);
      return new THREE.Vector3(p[0] + n[0] * k, p[1] + n[1] * k, z + (sn >= 0 ? rf : rb) * sn);
    });
  });
}

const DELTOID_Y = 0.85;   // 어깨(삼각근)를 위아래로 살짝 납작하게 (어깨선 위로 솟지 않게)

interface Dims { half: Fn; front: Fn; back: Fn }

/** 몸통 단면: 겨드랑이 아래는 정면 외곽선(가랑이 아래는 두 다리 바깥), 겨드랑이~어깨끝은 어깨 폭까지 넓어지고, 어깨선 위로는 옆목점까지 좁아짐 */
function bodyDims(g: BodyGeometry): Dims {
  const { armpitY, shoulderY, sw } = g;
  return {
    half: (y) =>
      y <= armpitY ? g.frontOuter(y)
      : y <= shoulderY ? lerp(g.frontOuter(armpitY), sw / 2, smoothstep((y - armpitY) / (shoulderY - armpitY)))
      : g.shoulderLineX(y),
    front: g.sideFront,
    back: g.sideBack,
  };
}

function bodyMeshes(g: BodyGeometry, arm: ArmModel, sArm: SideArmModel, mat: THREE.Material): THREE.Mesh[] {
  const { neckBaseY, chinY, crotch, ankleY, rU, H, head: h, neckHalf: n } = g;
  const b = bodyDims(g);
  const torso = trunkRings(crotch - 2, neckBaseY - 0.2, b.half, b.front, b.back);
  const neck = range(neckBaseY - 4, chinY + h * 0.3, 0.6).map((y) => {
    const f = g.sideFront(y), bk = g.sideBack(y);
    return ellipse(y, 0, (f + bk) / 2, n * 0.9, (f - bk) / 2, (f - bk) / 2);
  });
  const leg = legRings(ankleY * 0.6, crotch, g.frontOuter, g.frontInner, g.sideFront, g.sideBack);
  const armR = limbRings(arm, sArm, 0, arm.sTip, arm.rOut, arm.rIn, sArm.rFront, sArm.rBack);
  const meshes = [torso, neck, leg, mirror(leg), armR, mirror(armR)].map((r) => new THREE.Mesh(loft(r), mat));

  const ellipsoid = (x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), mat);
    m.position.set(x, y, z); m.scale.set(rx, ry, rz);
    return m;
  };
  // 머리, 어깨(삼각근), 발
  meshes.push(ellipsoid(0, H - 0.5 * h, 1, 0.345 * h, 0.5 * h, 0.44 * h));
  const J = arm.J, zJ = sArm.J[0];
  meshes.push(ellipsoid(J[0], J[1], zJ, rU, rU * DELTOID_Y, rU * 0.95), ellipsoid(-J[0], J[1], zJ, rU, rU * DELTOID_Y, rU * 0.95));
  const fl = H * 0.15, fx = g.legCx(ankleY);
  for (const k of [1, -1]) meshes.push(ellipsoid(k * fx, ankleY * 0.5, fl * 0.24, g.ankleHalf * 1.25 + 0.6, ankleY * 0.6, fl * 0.5));
  return meshes;
}

/** 먼저 입은 옷(under)의 몸통 겉면. 나중에 입은 옷(상의)이 그보다 안으로 들어가면 아래 옷이 비쳐 나오므로 최소 이만큼은 감쌈 */
function outerOf(under: Solid[]): Dims {
  const vals = (y: number, pick: (u: Solid) => number | null) => under.map(pick).filter((v): v is number => v !== null);
  const inT = (u: Solid, y: number) => !!u.trunk && y >= u.trunk.y0 && y <= u.trunk.y1;
  const inL = (u: Solid, y: number) => !!u.legs && y >= u.legs.y0 && y <= u.legs.y1;
  const GAP = 0.3;
  return {
    half: (y) => Math.max(-Infinity, ...vals(y, (u) => (inT(u, y) ? u.trunk!.half(y) : inL(u, y) ? u.legs!.outer(y) : null))) + GAP,
    front: (y) => Math.max(-Infinity, ...vals(y, (u) => (inT(u, y) ? u.trunk!.front(y) : inL(u, y) ? u.legs!.front(y) : null))) + GAP,
    back: (y) => Math.min(Infinity, ...vals(y, (u) => (inT(u, y) ? u.trunk!.back(y) : inL(u, y) ? u.legs!.back(y) : null))) - GAP,
  };
}

// 옷이 몸보다 작은(끼는) 곳: 옷을 몸 위에 붙여 그리고, 몸 굵기보다 작은 비율만큼 빨갛게
// (2% 옅게 · 4% 중간 · 8% 이상 가장 진함. 허벅지처럼 가는 곳은 1cm만 작아도 많이 낌)
const TIGHT = new THREE.Color("#d93025");
const ON_BODY = 0.25;        // 끼는 곳에서 옷이 몸 겉면보다 떠 있는 거리 (겹쳐서 깜빡이지 않게)
const tightColor = (base: THREE.Color, shortRatio: number) => base.clone().lerp(TIGHT, 0.85 * smoothstep(shortRatio / 0.08));
/** 몸 치수(body)보다 옷 치수(cloth)가 작은 비율 (크면 0) */
const short = (body: number, cloth: number) => (Math.abs(body) > 0.5 ? (Math.abs(body) - Math.abs(cloth)) / Math.abs(body) : 0);

type LegSection = { o: number; i: number; f: number; b: number };

/** 바지 다리 단면(오른쪽): 옷이 몸보다 작은 곳은 몸 위에 붙임. short = 몸보다 작은 비율 */
function pantsLegAt(g: BodyGeometry, l: NonNullable<Solid["legs"]>, y: number): LegSection & { short: number } {
  const go = l.outer(y), gi = l.inner(y), gf = l.front(y), gb = l.back(y);
  const bo = g.frontOuter(y), bi = g.frontInner(y), bf = g.sideFront(y), bb = g.sideBack(y);
  return {
    o: Math.max(go, bo + ON_BODY), i: Math.max(0.05, Math.min(gi, bi - ON_BODY)),
    f: Math.max(gf, bf + ON_BODY), b: Math.min(gb, bb - ON_BODY),
    short: Math.max(short(bo - bi, go - gi), short(bf - bb, gf - gb)),
  };
}

const legEllipse = (y: number, d: LegSection) => ellipse(y, (d.o + d.i) / 2, (d.f + d.b) / 2, pos((d.o - d.i) / 2), pos((d.f - d.b) / 2), pos((d.f - d.b) / 2));

/**
 * 가랑이 아래까지 내려오는 상의·치마·원피스: 타원 단면 하나로는 양옆의 두 다리를 다 감싸지 못해 다리가 옷 밖으로 삐져나옴.
 * 각 방향(각도)마다 안쪽 다리(몸·먼저 입은 바지)의 가장 바깥까지 단면을 넓혀 두 다리를 감싸게 함
 */
function encloseLegs(ring: Ring, legs: LegSection[], gap: number): Ring {
  if (!legs.length) return ring;
  const BINS = 180, need = new Array(BINS).fill(0);
  const bin = (x: number, z: number) => ((Math.round((Math.atan2(z, x) / (Math.PI * 2)) * BINS) % BINS) + BINS) % BINS;
  for (const d of legs) {
    for (const k of [1, -1]) {
      for (let j = 0; j < 96; j++) {
        const t = (j / 96) * Math.PI * 2, s = Math.sin(t);
        const x = k * ((d.o + d.i) / 2 + ((d.o - d.i) / 2) * Math.cos(t)), z = (d.f + d.b) / 2 + ((d.f - d.b) / 2) * s;
        const b = bin(x, z), r = Math.hypot(x, z) + gap;
        for (const n of [b - 1, b, b + 1]) need[(n + BINS) % BINS] = Math.max(need[(n + BINS) % BINS], r);
      }
    }
  }
  return ring.map((v) => {
    const r = Math.hypot(v.x, v.z), want = need[bin(v.x, v.z)];
    return want > r && r > 1e-6 ? new THREE.Vector3((v.x * want) / r, v.y, (v.z * want) / r) : v;
  });
}

function garmentMeshes(g: BodyGeometry, arm: ArmModel, sArm: SideArmModel, s: Solid, under: Solid[], base: THREE.Color, mat: THREE.Material): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  const body = bodyDims(g);
  if (s.trunk) {
    const t = s.trunk, u = outerOf(under);
    const rings: Ring[] = [], colors: THREE.Color[] = [];
    for (const y of range(t.y0, t.y1, 0.6)) {
      const gh = Math.max(t.half(y), u.half(y)), gf = Math.max(t.front(y), u.front(y)), gb = Math.min(t.back(y), u.back(y));
      const bh = body.half(y), bf = body.front(y), bb = body.back(y);
      // 바지 엉덩이 부분이 가랑이 아래로 살짝 내려온 연결부는 다리가 아니라 가랑이 높이 기준으로 끼는지 판단
      const yc = s.legs ? Math.max(y, g.crotch) : y;
      const ch = Math.max(t.half(yc), u.half(yc)), cf = Math.max(t.front(yc), u.front(yc)), cb = Math.min(t.back(yc), u.back(yc));
      const ring = ellipse(y, 0, 0, pos(Math.max(gh, bh + ON_BODY)), pos(Math.max(gf, bf + ON_BODY)), pos(-Math.min(gb, bb - ON_BODY)));
      // 가랑이 아래: 몸의 두 다리와 먼저 입은 바지 다리를 감쌈
      const legs: LegSection[] = y < g.crotch
        ? [{ o: g.frontOuter(y), i: g.frontInner(y), f: g.sideFront(y), b: g.sideBack(y) },
           ...under.filter((v) => v.legs && y >= v.legs.y0 && y <= v.legs.y1).map((v) => pantsLegAt(g, v.legs!, y))]
        : [];
      rings.push(encloseLegs(ring, legs, ON_BODY + 0.1));
      const [ph, pf, pb] = [body.half(yc), body.front(yc), body.back(yc)];
      colors.push(tightColor(base, Math.max(short(ph, ch), pf > 0 ? short(pf, cf) : 0, pb < 0 ? short(pb, cb) : 0)));
    }
    out.push(new THREE.Mesh(loft(rings, colors), mat));
  }
  if (s.legs) {
    const l = s.legs, rings: Ring[] = [], colors: THREE.Color[] = [];
    for (const y of range(l.y0, l.y1, 0.8)) {
      const d = pantsLegAt(g, l, y);
      rings.push(legEllipse(y, d));
      colors.push(tightColor(base, d.short));
    }
    out.push(new THREE.Mesh(loft(rings, colors), mat), new THREE.Mesh(loft(mirror(rings), colors), mat));
  }
  if (s.sleeve) {
    // 소매통은 치수가 없어 항상 팔 + 여유 (2D와 같음) → 끼는 표시 없음
    const v = s.sleeve, r = limbRings(arm, sArm, v.s0, v.s1, v.rOut, v.rIn, v.rFront, v.rBack);
    const colors = r.map(() => base);
    out.push(new THREE.Mesh(loft(r, colors), mat), new THREE.Mesh(loft(mirror(r), colors), mat));
    if (v.capR > 0) {
      for (const k of [1, -1]) {
        const geo = new THREE.SphereGeometry(1, 40, 28);
        geo.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: geo.attributes.position.count }, () => [base.r, base.g, base.b]).flat(), 3));
        const m = new THREE.Mesh(geo, mat);
        m.position.set(k * arm.J[0], arm.J[1], sArm.J[0]); m.scale.set(v.capR, v.capR * DELTOID_Y, v.capR);
        out.push(m);
      }
    }
  }
  return out;
}

function disposeGroup(group: THREE.Group) {
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
    }
  });
  group.clear();
}

const VIEWS = [
  { label: "정면", az: 0 },
  { label: "옆", az: -Math.PI / 2 },   // 2D 측면처럼 앞쪽이 화면 오른쪽
  { label: "뒤", az: Math.PI },
];

interface Ctx {
  renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera;
  controls: OrbitControls; group: THREE.Group; render: () => void; H: number;
}

export default function Fit3D({ g, arm, sArm, layers }: Fit3DProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const ctx = useRef<Ctx | null>(null);
  const [translucent, setTranslucent] = useState(false);
  const [error, setError] = useState(false);

  // 카메라를 키에 맞춰 마네킹 전체가 보이게 (az: 바라보는 방향)
  const aim = (az: number) => {
    const c = ctx.current;
    if (!c) return;
    const { camera, controls, H } = c;
    const vfov = (camera.fov * Math.PI) / 180;
    const dist = Math.max((H * 1.12) / 2 / Math.tan(vfov / 2), (H * 0.75) / 2 / (Math.tan(vfov / 2) * camera.aspect));
    controls.target.set(0, H * 0.5, 0);
    camera.position.set(Math.sin(az) * dist, H * 0.56, Math.cos(az) * dist);
    controls.update();
    c.render();
  };

  // 한 번만: 렌더러·카메라·조명·마우스 회전
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setError(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.domElement.style.display = "block";
    renderer.domElement.style.touchAction = "none";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0xb9aa9e, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 1.9);
    key.position.set(80, 220, 180);
    const rim = new THREE.DirectionalLight(0xffffff, 0.7);
    rim.position.set(-120, 120, -160);
    scene.add(key, rim);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(70, 64), new THREE.MeshBasicMaterial({ color: 0xf1f3f4 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.05;
    scene.add(floor);
    const group = new THREE.Group();
    scene.add(group);

    const camera = new THREE.PerspectiveCamera(30, 1, 1, 5000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.minDistance = 60;
    controls.maxDistance = 1400;
    controls.maxPolarAngle = Math.PI * 0.62;   // 바닥 아래로 내려가지 않게
    const render = () => renderer.render(scene, camera);
    controls.addEventListener("change", render);
    ctx.current = { renderer, scene, camera, controls, group, render, H: 0 };

    const resize = () => {
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      render();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    return () => {
      ro.disconnect();
      controls.dispose();
      disposeGroup(group);
      floor.geometry.dispose();
      (floor.material as THREE.Material).dispose();
      renderer.dispose();
      renderer.domElement.remove();
      ctx.current = null;
    };
  }, []);

  // 치수·색·반투명이 바뀌면 마네킹과 옷을 다시 만듦 (카메라 각도는 유지, 키가 바뀌면 다시 맞춤)
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    disposeGroup(c.group);
    const skin = new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.7, side: THREE.DoubleSide });
    c.group.add(...bodyMeshes(g, arm, sArm, skin));
    layers.forEach((l, i) => {
      // 색은 꼭짓점마다 (끼는 곳은 빨갛게) → 재질 색은 흰색
      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 0.88, side: THREE.DoubleSide,
        // 옷과 몸이 같은 크기인 곳(딱 맞음)은 옷이 보이도록 깊이를 살짝 앞으로
        polygonOffset: true, polygonOffsetFactor: -1 - i, polygonOffsetUnits: -2 - 2 * i,
        transparent: translucent, opacity: translucent ? 0.42 : 1, depthWrite: !translucent,
      });
      const under = layers.slice(0, i).map((u) => u.solid);
      c.group.add(...garmentMeshes(g, arm, sArm, l.solid, under, new THREE.Color(l.color), mat));
    });
    if (Math.abs(c.H - g.H) > 0.5) { c.H = g.H; aim(0); }
    c.render();
    // aim은 ctx만 쓰므로 의존성에서 제외
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g, arm, sArm, layers, translucent]);

  if (error) {
    return <div style={{ ...center, color: "#5f6368" }}>이 브라우저에서는 3D 보기를 지원하지 않습니다 (WebGL 사용 불가)</div>;
  }

  return (
    <div style={{ position: "relative", flex: 1, minHeight: 0, borderRadius: 8, background: "linear-gradient(#fafafa, #fff)" }}>
      <div ref={hostRef} style={{ position: "absolute", inset: 0, cursor: "grab" }} />
      <div style={{ position: "absolute", top: 6, left: 6, display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
        {VIEWS.map((v) => (
          <button key={v.label} type="button" onClick={() => aim(v.az)} style={chip}>{v.label}</button>
        ))}
        <label style={{ ...chip, display: "inline-flex", alignItems: "center", gap: 4 }}>
          <input type="checkbox" checked={translucent} onChange={(e) => setTranslucent(e.target.checked)} style={{ margin: 0 }} />
          옷 반투명
        </label>
      </div>
      <div style={{ position: "absolute", bottom: 6, left: 0, right: 0, textAlign: "center", fontSize: 11, color: "#80868b", pointerEvents: "none" }}>
        드래그: 돌리기 · 휠/두 손가락: 확대·축소
      </div>
    </div>
  );
}

const chip: React.CSSProperties = {
  padding: "3px 9px", borderRadius: 6, border: "1px solid #dadce0", background: "rgba(255,255,255,.92)",
  fontSize: 12, color: "#3c4043", cursor: "pointer",
};
const center: React.CSSProperties = { flex: 1, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, textAlign: "center", padding: 16 };
