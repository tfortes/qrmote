/**
 * Game 4: 3D Orbit Showcase
 * Showcases: 60 Hz Virtual 3D Trackball (l=mini, m=trackball) with zero-gimbal-lock
 * 3D object inspection, 3 procedural 3D models (Torus Knot, Starfighter, Geodesic Core),
 * smooth spring zoom (South), render style / exploded view toggle (North), and Prev/Next (West/East).
 */

const W = 960;
const H = 540;
const CX = W / 2;
const CY = H / 2 + 6;
const FOV = 620;
const CAM_Z = 4.6;

// ---------- Vector & 3x3 Rotation Matrix Math ----------
function vSub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function vCross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function vDot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function vNorm(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function matIdentity() {
  return [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

function matMul(a, b) {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],

    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],

    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
}

function matVec(m, v) {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

function matOrthonormalize(m) {
  const x = vNorm([m[0], m[3], m[6]]);
  const z = vNorm(vCross(x, [m[1], m[4], m[7]]));
  const y = vNorm(vCross(z, x));
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

// Incremental screen-space trackball rotation (Rodrigues with kz = 0):
// +X is right, +Y is up, +Z is toward viewer.
// dRollX > 0 rolls front face (+Z) toward +X (right); dRollY > 0 rolls front face toward +Y (up).
function matTrackballDelta(dRollX, dRollY) {
  const angle = Math.hypot(dRollX, dRollY);
  if (angle < 1e-6) return matIdentity();
  const kx = -dRollY / angle;
  const ky = dRollX / angle;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [
    c + kx * kx * t, kx * ky * t,     ky * s,
    ky * kx * t,     c + ky * ky * t, -kx * s,
    -ky * s,         kx * s,          c,
  ];
}

// ---------- Color Helper ----------
function hslToRgb(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
  };
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

function makeTri(v0, v1, v2, rgb, { emissive = 0, edgeRgb = null } = {}) {
  const normal = vNorm(vCross(vSub(v1, v0), vSub(v2, v0)));
  const center = [
    (v0[0] + v1[0] + v2[0]) / 3,
    (v0[1] + v1[1] + v2[1]) / 3,
    (v0[2] + v1[2] + v2[2]) / 3,
  ];
  return { v0, v1, v2, normal, center, rgb, emissive, edgeRgb };
}

function addQuad(tris, a, b, c, d, rgb, opts) {
  tris.push(makeTri(a, b, c, rgb, opts));
  tris.push(makeTri(a, c, d, rgb, opts));
}

// ---------- Model 1: Chromatic Torus Knot (p=2, q=3) ----------
function buildTorusKnot() {
  const tris = [];
  const segU = 64;
  const segV = 12;
  const p = 2;
  const q = 3;
  const tubeR = 0.34;
  const scale = 0.56;

  function knotPoint(u) {
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const r = Math.cos(q * u) + 2.15;
    return [
      r * Math.cos(p * u) * scale,
      r * Math.sin(p * u) * scale,
      -Math.sin(q * u) * 1.15 * scale,
    ];
  }

  const rings = [];
  for (let i = 0; i < segU; i++) {
    const u = (i / segU) * Math.PI * 2;
    const pt = knotPoint(u);
    const ptNext = knotPoint(u + 0.005);
    const tangent = vNorm(vSub(ptNext, pt));
    const up = Math.abs(tangent[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const normal = vNorm(vCross(tangent, up));
    const binorm = vNorm(vCross(tangent, normal));

    const ring = [];
    for (let j = 0; j < segV; j++) {
      const v = (j / segV) * Math.PI * 2;
      const cv = Math.cos(v) * tubeR;
      const sv = Math.sin(v) * tubeR;
      ring.push([
        pt[0] + normal[0] * cv + binorm[0] * sv,
        pt[1] + normal[1] * cv + binorm[1] * sv,
        pt[2] + normal[2] * cv + binorm[2] * sv,
      ]);
    }
    rings.push({ ring, hue: (185 + (i / segU) * 145) % 360 });
  }

  for (let i = 0; i < segU; i++) {
    const cur = rings[i];
    const nxt = rings[(i + 1) % segU];
    const rgb = hslToRgb(cur.hue, 0.85, 0.54);
    for (let j = 0; j < segV; j++) {
      const jn = (j + 1) % segV;
      // Outward right-handed winding: dP/dv x dP/du points radially outward from tube axis
      addQuad(tris, cur.ring[j], cur.ring[jn], nxt.ring[jn], nxt.ring[j], rgb);
    }
  }

  return {
    name: 'Chromatic Torus Knot',
    shortName: 'Torus Knot',
    accent: '#00e5ff',
    tris,
  };
}

// ---------- Model 2: Orbital Starfighter ----------
function buildStarfighter() {
  const tris = [];
  const hullLight = [214, 224, 238];
  const hullMid = [132, 150, 174];
  const hullDark = [58, 70, 92];
  const wingTrim = [0, 212, 245];
  const canopy = [56, 238, 255];
  const engineGlow = [255, 102, 54];

  function addBox(cx, cy, cz, sx, sy, sz, rgb, opts = {}) {
    const x0 = cx - sx, x1 = cx + sx;
    const y0 = cy - sy, y1 = cy + sy;
    const z0 = cz - sz, z1 = cz + sz;
    const p = [
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], // front (+Z)
      [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], // back (-Z)
    ];
    addQuad(tris, p[0], p[1], p[2], p[3], rgb, opts); // +Z
    addQuad(tris, p[5], p[4], p[7], p[6], rgb, opts); // -Z
    addQuad(tris, p[4], p[0], p[3], p[7], rgb, opts); // -X
    addQuad(tris, p[1], p[5], p[6], p[2], rgb, opts); // +X
    addQuad(tris, p[3], p[2], p[6], p[7], rgb, opts); // +Y
    addQuad(tris, p[4], p[5], p[1], p[0], rgb, opts); // -Y
  }

  // Pointed nose cone (+Z forward)
  const nose = [0, 0.02, 1.85];
  const fRing = [
    [-0.28, -0.14, 0.72],
    [0.28, -0.14, 0.72],
    [0.32, 0.14, 0.72],
    [-0.32, 0.14, 0.72],
  ];
  const mRing = [
    [-0.38, -0.18, -0.45],
    [0.38, -0.18, -0.45],
    [0.40, 0.18, -0.45],
    [-0.40, 0.18, -0.45],
  ];
  const tailRing = [
    [-0.30, -0.15, -1.25],
    [0.30, -0.15, -1.25],
    [0.30, 0.15, -1.25],
    [-0.30, 0.15, -1.25],
  ];

  // Nose facets (outward CCW when viewed from outside)
  tris.push(makeTri(nose, fRing[0], fRing[1], hullDark));
  tris.push(makeTri(nose, fRing[1], fRing[2], hullMid));
  tris.push(makeTri(nose, fRing[2], fRing[3], hullLight));
  tris.push(makeTri(nose, fRing[3], fRing[0], hullMid));

  // Main fuselage segments (outward normals away from centerline)
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const col = i === 2 ? hullLight : (i === 0 ? hullDark : hullMid);
    addQuad(tris, fRing[j], fRing[i], mRing[i], mRing[j], col);
    addQuad(tris, mRing[j], mRing[i], tailRing[i], tailRing[j], col);
  }
  // Rear bulkhead (-Z outward)
  addQuad(tris, tailRing[3], tailRing[2], tailRing[1], tailRing[0], hullDark);

  // Glowing cockpit canopy (outward normals)
  const cTopF = [0, 0.36, 0.35];
  const cTopB = [0, 0.38, -0.22];
  const cBase = [
    [-0.22, 0.16, 0.56],
    [0.22, 0.16, 0.56],
    [0.24, 0.18, -0.42],
    [-0.24, 0.18, -0.42],
  ];
  tris.push(makeTri(cBase[0], cBase[1], cTopF, canopy, { emissive: 0.45 }));
  addQuad(tris, cBase[1], cBase[2], cTopB, cTopF, canopy, { emissive: 0.38 });
  addQuad(tris, cBase[3], cBase[0], cTopF, cTopB, canopy, { emissive: 0.38 });
  tris.push(makeTri(cBase[2], cBase[3], cTopB, canopy, { emissive: 0.32 }));

  // Swept delta wings (left & right mirrored, outward normals)
  for (const s of [-1, 1]) {
    const rF = [s * 0.34, 0.02, 0.35];
    const rB = [s * 0.36, 0.02, -0.95];
    const tipF = [s * 1.68, -0.08, -0.58];
    const tipB = [s * 1.56, -0.08, -1.06];
    const thick = 0.06;
    const top = [rF, tipF, tipB, rB].map((v) => [v[0], v[1] + thick, v[2]]);
    const bot = [rF, tipF, tipB, rB].map((v) => [v[0], v[1] - thick, v[2]]);

    if (s === 1) {
      addQuad(tris, top[0], top[1], top[2], top[3], hullLight);
      addQuad(tris, bot[0], bot[3], bot[2], bot[1], hullDark);
      addQuad(tris, top[1], top[0], bot[0], bot[1], wingTrim, { emissive: 0.3 });
      addQuad(tris, top[2], top[1], bot[1], bot[2], wingTrim, { emissive: 0.4 });
      addQuad(tris, top[3], top[2], bot[2], bot[3], hullMid);
    } else {
      addQuad(tris, top[0], top[3], top[2], top[1], hullLight);
      addQuad(tris, bot[0], bot[1], bot[2], bot[3], hullDark);
      addQuad(tris, top[0], top[1], bot[1], bot[0], wingTrim, { emissive: 0.3 });
      addQuad(tris, top[1], top[2], bot[2], bot[1], wingTrim, { emissive: 0.4 });
      addQuad(tris, top[2], top[3], bot[3], bot[2], hullMid);
    }

    // Wingtip laser pods
    addBox(s * 1.62, -0.08, -0.52, 0.07, 0.07, 0.38, hullMid);
    addBox(s * 1.62, -0.08, -0.08, 0.04, 0.04, 0.14, wingTrim, { emissive: 0.55 });

    // Twin rear engine nacelles + glowing nozzles
    addBox(s * 0.46, -0.02, -0.98, 0.14, 0.14, 0.36, hullDark);
    addBox(s * 0.46, -0.02, -1.36, 0.11, 0.11, 0.05, engineGlow, { emissive: 0.85 });
  }

  // Dorsal tail fin (outward normals)
  const finL = [
    [-0.04, 0.16, -0.35],
    [-0.04, 0.16, -1.18],
    [-0.02, 0.72, -1.24],
    [-0.02, 0.64, -0.92],
  ];
  const finR = finL.map((v) => [-v[0], v[1], v[2]]);
  addQuad(tris, finL[1], finL[0], finL[3], finL[2], hullMid); // -X face
  addQuad(tris, finR[0], finR[1], finR[2], finR[3], hullMid); // +X face
  addQuad(tris, finL[0], finR[0], finR[3], finL[3], wingTrim, { emissive: 0.35 }); // front leading edge
  addQuad(tris, finL[3], finR[3], finR[2], finL[2], hullLight); // top crest
  addQuad(tris, finL[2], finR[2], finR[1], finL[1], hullDark); // rear trailing edge

  return {
    name: 'Orbital Starfighter',
    shortName: 'Starfighter',
    accent: '#ff6a3d',
    tris,
  };
}

// ---------- Model 3: Geodesic Relic Core ----------
function buildGeodesicCore() {
  const tris = [];
  const phi = (1 + Math.sqrt(5)) / 2;
  const baseVerts = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
  ].map(vNorm);

  let faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];

  // Subdivide icosahedron once for a crisp 80-face geodesic sphere
  const verts = baseVerts.slice();
  const midCache = new Map();
  function midpoint(i, j) {
    const key = i < j ? `${i}_${j}` : `${j}_${i}`;
    if (midCache.has(key)) return midCache.get(key);
    const a = verts[i], b = verts[j];
    const m = vNorm([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]);
    const idx = verts.length;
    verts.push(m);
    midCache.set(key, idx);
    return idx;
  }

  const subFaces = [];
  for (const [a, b, c] of faces) {
    const ab = midpoint(a, b);
    const bc = midpoint(b, c);
    const ca = midpoint(c, a);
    subFaces.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
  }

  const coreR = 0.86;
  for (let i = 0; i < subFaces.length; i++) {
    const [a, b, c] = subFaces[i];
    const v0 = verts[a].map((n) => n * coreR);
    const v1 = verts[b].map((n) => n * coreR);
    const v2 = verts[c].map((n) => n * coreR);
    // Alternate emerald crystal & bright gold accent triangles, guaranteed outward normal
    const isGold = i % 4 === 3;
    const rgb = isGold ? [250, 198, 56] : [36, 212, 132];
    let tri = makeTri(v0, v1, v2, rgb, { emissive: isGold ? 0.35 : 0.12 });
    if (vDot(tri.normal, tri.center) < 0) {
      tri = makeTri(v0, v2, v1, rgb, { emissive: isGold ? 0.35 : 0.12 });
    }
    tris.push(tri);
  }

  // Add two angled gyroscope halo rings around the geodesic core
  function addRing(radius, tube, tiltX, tiltZ, rgb) {
    const segs = 36;
    const cx = Math.cos(tiltX), sx = Math.sin(tiltX);
    const cz = Math.cos(tiltZ), sz = Math.sin(tiltZ);
    function xform(v) {
      // Rotate X then Z
      const y1 = v[1] * cx - v[2] * sx;
      const z1 = v[1] * sx + v[2] * cx;
      const x2 = v[0] * cz - y1 * sz;
      const y2 = v[0] * sz + y1 * cz;
      return [x2, y2, z1];
    }
    const profile = [
      [-tube, -tube * 0.55],
      [tube, -tube * 0.55],
      [tube, tube * 0.55],
      [-tube, tube * 0.55],
    ];
    const rings = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      rings.push(profile.map(([dr, dy]) => xform([(radius + dr) * ca, dy, (radius + dr) * sa])));
    }
    for (let i = 0; i < segs; i++) {
      const r0 = rings[i];
      const r1 = rings[(i + 1) % segs];
      for (let j = 0; j < 4; j++) {
        const jn = (j + 1) % 4;
        // Outward normal around rectangular ring tube
        addQuad(tris, r0[j], r0[jn], r1[jn], r1[j], rgb, { emissive: 0.22 });
      }
    }
  }

  addRing(1.36, 0.055, 0.55, 0.32, [0, 229, 255]);
  addRing(1.62, 0.045, -0.78, -0.45, [250, 198, 56]);

  return {
    name: 'Geodesic Relic Core',
    shortName: 'Geodesic',
    accent: '#22c55e',
    tris,
  };
}

const STYLES = ['Shaded', 'Hologram', 'Exploded'];
const ZOOM_STOPS = [1.0, 1.42, 0.72];

export class Showcase3DGame {
  constructor(session, audio) {
    this.session = session;
    this.audio = audio;
    this.models = [buildTorusKnot(), buildStarfighter(), buildGeodesicCore()];
    this.modelIdx = 0;
    this.styleIdx = 0;
    this.zoomIdx = 0;

    this.rot = matMul(matTrackballDelta(0.52, -0.28), matIdentity());
    this.zoom = 1.0;
    this.modelScale = 0.01;
    this.explodeAmt = 0;
    this.spinEnergy = 0;
    this.time = 0;
    this.idleTime = 3.5; // Starts gently rotating until user flicks
    this.banner = { text: '', sub: '', timer: 0 };
    this.stars = Array.from({ length: 65 }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      r: 0.7 + Math.random() * 1.4,
      a: 0.14 + Math.random() * 0.4,
      tw: Math.random() * Math.PI * 2,
    }));

    this._announceModel(false);
  }

  getMeta() {
    return {
      id: 'showcase',
      title: '3D Orbit Showcase',
      layout: 'mini',
      left: ['trackball'],
      center: ['sys'],
      right: ['face'],
      trackball: 'vel',
      buttons: { w: '◀', e: '▶', s: 'Zoom', n: 'Style', '+': 'Reset' },
      dpad: 8,
      rate: 60,
      invertGyroY: false,
      labelPrefix: '3D Orbit',
      controls: 'Flick Trackball to spin in 3D · ◀ / ▶ Prev & Next object · Zoom · Style / Exploded · Reset',
    };
  }

  _announceModel(withFeedback = true) {
    const m = this.models[this.modelIdx];
    this.modelScale = 0.18;
    this.banner = {
      text: m.name,
      sub: `Model ${this.modelIdx + 1} of ${this.models.length} · ${STYLES[this.styleIdx]}`,
      timer: 1.5,
    };
    if (withFeedback) {
      this.audio.playCrystal(this.modelIdx * 2);
      for (const p of this.session.players) {
        if (p.connected) {
          this.session.sendFeedback(p.id, {
            color: m.accent,
            label: `${p.name} · ${m.shortName}`,
            rumble: 'tick',
          });
        }
      }
    }
  }

  _switchModel(delta) {
    this.modelIdx = (this.modelIdx + delta + this.models.length) % this.models.length;
    this._announceModel(true);
  }

  _cycleZoom() {
    this.zoomIdx = (this.zoomIdx + 1) % ZOOM_STOPS.length;
    const z = ZOOM_STOPS[this.zoomIdx];
    this.banner = {
      text: `Zoom ${z.toFixed(2).replace(/\.00$/, '.0')}×`,
      sub: this.models[this.modelIdx].name,
      timer: 0.9,
    };
    this.audio.playTurn();
  }

  _cycleStyle() {
    this.styleIdx = (this.styleIdx + 1) % STYLES.length;
    this.banner = {
      text: STYLES[this.styleIdx],
      sub: this.models[this.modelIdx].name,
      timer: 1.1,
    };
    this.audio.playHop();
    for (const p of this.session.players) {
      if (p.connected) this.session.rumble(p.id, 'tick');
    }
  }

  update(dt) {
    this.time += dt;
    if (this.banner.timer > 0) this.banner.timer = Math.max(0, this.banner.timer - dt);

    // Smooth springs for zoom, model swap pop-in, and exploded view
    const targetZoom = ZOOM_STOPS[this.zoomIdx];
    this.zoom += (targetZoom - this.zoom) * Math.min(1, dt * 8.5);
    this.modelScale += (1 - this.modelScale) * Math.min(1, dt * 9.5);
    const targetExplode = STYLES[this.styleIdx] === 'Exploded' ? 1 : 0;
    this.explodeAmt += (targetExplode - this.explodeAmt) * Math.min(1, dt * 7.5);

    // Combine input from any connected phone
    let spinX = 0;
    let spinY = 0;
    let anyActive = false;

    for (let pid = 0; pid < 4; pid++) {
      const pMeta = this.session.players[pid];
      if (!pMeta.connected) continue;
      const inp = this.session.readInput(pid);

      if (Math.hypot(inp.tbx, inp.tby) > 0.015) {
        spinX += inp.tbx;
        spinY += inp.tby;
        anyActive = true;
      } else if (Math.hypot(inp.lx, inp.ly) > 0.015) {
        spinX += inp.lx;
        spinY += inp.ly;
        anyActive = true;
      }

      if (inp.justPressed.has('w')) {
        this._switchModel(-1);
        anyActive = true;
      } else if (inp.justPressed.has('e')) {
        this._switchModel(1);
        anyActive = true;
      }

      if (inp.justPressed.has('s')) {
        this._cycleZoom();
        anyActive = true;
      }
      if (inp.justPressed.has('n')) {
        this._cycleStyle();
        anyActive = true;
      }
    }

    const spinMag = Math.hypot(spinX, spinY);
    this.spinEnergy += (Math.min(1, spinMag) - this.spinEnergy) * Math.min(1, dt * 8);

    if (anyActive) {
      this.idleTime = 0;
      if (spinMag > 0.015) {
        const rotSpeed = 4.6;
        const delta = matTrackballDelta(spinX * rotSpeed * dt, spinY * rotSpeed * dt);
        this.rot = matOrthonormalize(matMul(delta, this.rot));
      }
    } else {
      this.idleTime += dt;
      if (this.idleTime > 2.8) {
        // Gentle gallery turntable when idle
        const fade = Math.min(1, (this.idleTime - 2.8) / 1.5);
        const delta = matTrackballDelta(0.42 * fade * dt, 0.08 * Math.sin(this.time * 0.5) * fade * dt);
        this.rot = matOrthonormalize(matMul(delta, this.rot));
      }
    }
  }

  render(ctx) {
    const model = this.models[this.modelIdx];
    const style = STYLES[this.styleIdx];
    const isHolo = style === 'Hologram';

    // Dark studio backdrop
    const bg = ctx.createRadialGradient(CX, CY - 30, 20, CX, CY, 540);
    bg.addColorStop(0, '#121a2b');
    bg.addColorStop(0.6, '#0a0f1a');
    bg.addColorStop(1, '#060910');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle ambient stars
    for (const st of this.stars) {
      const a = st.a * (0.65 + 0.35 * Math.sin(this.time * 1.4 + st.tw));
      ctx.fillStyle = `rgba(210, 230, 255, ${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle studio floor rings & soft cast shadow
    const shadowY = H - 56;
    ctx.save();
    ctx.strokeStyle = this.spinEnergy > 0.05
      ? `rgba(0, 229, 255, ${(0.11 + this.spinEnergy * 0.18).toFixed(2)})`
      : 'rgba(148, 163, 184, 0.11)';
    ctx.lineWidth = 1;
    for (const rx of [120, 200, 280]) {
      ctx.beginPath();
      ctx.ellipse(CX, shadowY, rx * (0.85 + 0.15 * this.zoom), rx * 0.14, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    const shGrad = ctx.createRadialGradient(CX, shadowY, 4, CX, shadowY, 130 * this.zoom);
    shGrad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    shGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = shGrad;
    ctx.beginPath();
    ctx.ellipse(CX, shadowY, 130 * this.zoom, 24 * this.zoom, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Transform & project all triangles (right-handed: +X right, +Y up, +Z toward viewer)
    const lightKey = vNorm([-0.48, 0.64, 0.60]);
    const lightRim = vNorm([0.65, -0.35, -0.66]);
    const halfSpec = vNorm([-0.30, 0.45, 0.84]);
    const totalScale = this.zoom * this.modelScale;
    const explode = this.explodeAmt * 0.42;

    const renderList = [];
    for (let i = 0; i < model.tris.length; i++) {
      const tri = model.tris[i];
      const n = matVec(this.rot, tri.normal);

      // Exploded offset pushes each triangle outward along its rotated normal + centroid
      const cRot = explode ? matVec(this.rot, tri.center) : null;
      const offX = explode ? (n[0] * 0.55 + cRot[0] * 0.45) * explode : 0;
      const offY = explode ? (n[1] * 0.55 + cRot[1] * 0.45) * explode : 0;
      const offZ = explode ? (n[2] * 0.55 + cRot[2] * 0.45) * explode : 0;

      const p0 = matVec(this.rot, tri.v0);
      const p1 = matVec(this.rot, tri.v1);
      const p2 = matVec(this.rot, tri.v2);

      const a0 = [(p0[0] + offX) * totalScale, (p0[1] + offY) * totalScale, (p0[2] + offZ) * totalScale];
      const a1 = [(p1[0] + offX) * totalScale, (p1[1] + offY) * totalScale, (p1[2] + offZ) * totalScale];
      const a2 = [(p2[0] + offX) * totalScale, (p2[1] + offY) * totalScale, (p2[2] + offZ) * totalScale];

      // Camera sits at (0, 0, +CAM_Z) looking toward -Z
      const z0 = CAM_Z - a0[2];
      const z1 = CAM_Z - a1[2];
      const z2 = CAM_Z - a2[2];
      if (z0 < 0.3 || z1 < 0.3 || z2 < 0.3) continue;

      const sx0 = CX + (a0[0] * FOV) / z0;
      const sy0 = CY - (a0[1] * FOV) / z0;
      const sx1 = CX + (a1[0] * FOV) / z1;
      const sy1 = CY - (a1[1] * FOV) / z1;
      const sx2 = CX + (a2[0] * FOV) / z2;
      const sy2 = CY - (a2[1] * FOV) / z2;

      // Right-handed outward CCW triangles project to negative 2D area when canvas +Y is down
      const area = (sx1 - sx0) * (sy2 - sy0) - (sy1 - sy0) * (sx2 - sx0);
      if (!isHolo && explode < 0.04 && area >= 0) continue;

      const avgZ = (z0 + z1 + z2) / 3;
      const faceN = area > 0 ? [-n[0], -n[1], -n[2]] : n;

      // Key diffuse + specular + cool rim
      const diff = Math.max(0, vDot(faceN, lightKey));
      const rim = Math.pow(Math.max(0, 1 - Math.abs(faceN[2])), 2.1) * Math.max(0.25, vDot(faceN, lightRim) + 0.5);
      const spec = Math.pow(Math.max(0, vDot(faceN, halfSpec)), 14);

      renderList.push({
        sx0, sy0, sx1, sy1, sx2, sy2, avgZ,
        rgb: tri.rgb,
        emissive: tri.emissive,
        diff, rim, spec,
      });
    }

    // Painter's algorithm: farthest first
    renderList.sort((a, b) => b.avgZ - a.avgZ);

    for (let i = 0; i < renderList.length; i++) {
      const f = renderList[i];
      ctx.beginPath();
      ctx.moveTo(f.sx0, f.sy0);
      ctx.lineTo(f.sx1, f.sy1);
      ctx.lineTo(f.sx2, f.sy2);
      ctx.closePath();

      if (isHolo) {
        const depthFade = Math.max(0.12, Math.min(0.85, 1.45 - f.avgZ * 0.2));
        ctx.fillStyle = `rgba(${f.rgb[0]}, ${f.rgb[1]}, ${f.rgb[2]}, ${(0.07 * depthFade).toFixed(3)})`;
        ctx.fill();
        ctx.strokeStyle = `rgba(${f.rgb[0]}, ${f.rgb[1]}, ${f.rgb[2]}, ${(0.72 * depthFade).toFixed(3)})`;
        ctx.lineWidth = 1.05;
        ctx.stroke();
      } else {
        const amb = 0.22 + f.emissive * 0.6;
        const lit = Math.min(1.25, amb + f.diff * 0.78);
        const r = Math.min(255, Math.round(f.rgb[0] * lit + f.spec * 135 + f.rim * 38));
        const g = Math.min(255, Math.round(f.rgb[1] * lit + f.spec * 145 + f.rim * 72));
        const b = Math.min(255, Math.round(f.rgb[2] * lit + f.spec * 165 + f.rim * 95));
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fill();
        ctx.strokeStyle = `rgba(${Math.min(255, r + 26)},${Math.min(255, g + 26)},${Math.min(255, b + 30)},0.32)`;
        ctx.lineWidth = 0.75;
        ctx.stroke();
      }
    }

    // Top HUD
    ctx.save();
    ctx.fillStyle = 'rgba(9, 13, 22, 0.72)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(18, 16, 290, 56, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = model.accent;
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`OBJECT ${this.modelIdx + 1} / ${this.models.length}  ·  ${style.toUpperCase()}`, 32, 36);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 17px "Space Grotesk", sans-serif';
    ctx.fillText(model.name, 32, 59);

    // 3-model indicator dots inside the top-left HUD pill
    for (let i = 0; i < this.models.length; i++) {
      ctx.beginPath();
      ctx.arc(260 + i * 14, 32, i === this.modelIdx ? 4 : 3, 0, Math.PI * 2);
      ctx.fillStyle = i === this.modelIdx ? model.accent : 'rgba(148, 163, 184, 0.35)';
      ctx.fill();
    }

    // Top-right Zoom pill
    ctx.fillStyle = 'rgba(9, 13, 22, 0.72)';
    ctx.beginPath();
    ctx.roundRect(W - 156, 16, 138, 38, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`ZOOM ${this.zoom.toFixed(2)}×`, W - 30, 40);

    // Bottom subtle action bar
    ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
    ctx.font = '500 12px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Flick Trackball Spin  ·  ◀ / ▶ Object  ·  Zoom  ·  Style / Explode  ·  Reset', CX, H - 18);

    // Center toast banner on model/mode change
    if (this.banner.timer > 0) {
      const alpha = Math.min(1, this.banner.timer * 2.2);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(8, 12, 20, 0.82)';
      ctx.strokeStyle = model.accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(CX - 150, 20, 300, 52, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 17px "Space Grotesk", sans-serif';
      ctx.fillText(this.banner.text, CX, 44);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 12px "Space Grotesk", sans-serif';
      ctx.fillText(this.banner.sub, CX, 62);
    }
    ctx.restore();
  }
}
