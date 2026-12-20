import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { registerSW } from "virtual:pwa-register";
import "./style.css";
import {
  CARS,
  LEVELS,
  clamp,
  roadCenterY,
  starsFor,
  stepCar,
  VEHICLES,
  type VehicleType,
  type CarState,
  type Level,
} from "./game";
registerSW({ immediate: true });
const $ = (id: string) => document.getElementById(id)!;
interface Save {
  coins: number;
  unlocked: number;
  stars: Record<number, number>;
  cars: string[];
  car: string;
  sound: boolean;
}
const save: Save = JSON.parse(
  localStorage.getItem("rakna-dairi") ||
    '{"coins":0,"unlocked":1,"stars":{},"cars":["white"],"car":"white","sound":true}',
);
const persist = () => localStorage.setItem("rakna-dairi", JSON.stringify(save));
const input = { gas: false, brake: false, left: false, right: false };
let current = 0,
  camMode = 0,
  stopIndex = 0,
  satisfaction = 100,
  brtTimer = 0,
  playing = false,
  timeLeft = 0,
  damage = 0,
  parkTimer = 0,
  crashCooldown = 0;

/* ---------- Original Egyptian shaabi-style music + SFX (WebAudio, no samples) ---------- */
class AudioEngine {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  engineOsc: OscillatorNode | null = null;
  engineGain: GainNode | null = null;
  step = 0;
  nextTime = 0;
  timer = 0;
  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.gain.value = save.sound ? 0.9 : 0;
    this.master.connect(this.ctx.destination);
    const o = this.ctx.createOscillator(),
      g = this.ctx.createGain(),
      f = this.ctx.createBiquadFilter();
    o.type = "sawtooth";
    o.frequency.value = 55;
    f.type = "lowpass";
    f.frequency.value = 420;
    g.gain.value = 0;
    o.connect(f);
    f.connect(g);
    g.connect(this.master);
    o.start();
    this.engineOsc = o;
    this.engineGain = g;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 80);
  }
  setMuted(m: boolean) {
    if (this.master && this.ctx)
      this.master.gain.linearRampToValueAtTime(m ? 0 : 0.9, this.ctx.currentTime + 0.1);
  }
  engine(speed: number, on: boolean) {
    if (!this.ctx || !this.engineOsc || !this.engineGain) return;
    this.engineOsc.frequency.setTargetAtTime(
      52 + Math.abs(speed) * 0.42,
      this.ctx.currentTime,
      0.08,
    );
    this.engineGain.gain.setTargetAtTime(
      on ? 0.028 + (Math.abs(speed) / 335) * 0.05 : 0,
      this.ctx.currentTime,
      0.1,
    );
  }
  private tone(freq: number, t: number, dur: number, type: OscillatorType, vol: number, slide = 0) {
    if (!this.ctx || !this.master) return;
    const o = this.ctx.createOscillator(),
      g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  private noise(t: number, dur: number, vol: number, freq: number) {
    if (!this.ctx || !this.master) return;
    const len = Math.floor(this.ctx.sampleRate * dur),
      buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate),
      d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = this.ctx.createBufferSource(),
      f = this.ctx.createBiquadFilter(),
      g = this.ctx.createGain();
    s.buffer = buf;
    f.type = "bandpass";
    f.frequency.value = freq;
    g.gain.value = vol;
    s.connect(f);
    f.connect(g);
    g.connect(this.master);
    s.start(t);
  }
  private schedule() {
    if (!this.ctx) return;
    const spb = 60 / 132 / 2; // 132bpm eighth notes
    while (this.nextTime < this.ctx.currentTime + 0.22) {
      const t = this.nextTime,
        s = this.step % 32;
      // tabla: dum / tek pattern
      if (s % 8 === 0 || s % 8 === 3 || s === 14 || s === 22)
        this.tone(118, t, 0.16, "sine", 0.5, -55);
      if (s % 2 === 1) this.noise(t, 0.045, 0.1, 5200);
      if (s % 8 === 6) this.noise(t, 0.07, 0.16, 3200);
      // bass on hijaz root
      if (s % 4 === 0)
        this.tone([73.4, 73.4, 87.3, 65.4][Math.floor(s / 8)], t, 0.34, "triangle", 0.3);
      // original accordion-ish lead, hijaz scale (D Eb F# G A Bb C)
      const lead = [
        293.7, 0, 311.1, 370, 0, 392, 370, 311.1, 293.7, 0, 440, 392, 370, 311.1, 293.7, 0, 293.7,
        0, 311.1, 370, 587.3, 0, 466.2, 440, 392, 370, 311.1, 370, 293.7, 0, 0, 0,
      ];
      const n = lead[s];
      if (n) this.tone(n, t, 0.21, "sawtooth", 0.055);
      this.step++;
      this.nextTime += spb;
    }
  }
  horn() {
    this.hornFor("private", 1);
  }
  hornFor(type: VehicleType, volume = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime,
      spec = VEHICLES[type];
    const reps = type === "taxi" || type === "tuktuk" ? 2 : 1;
    for (let i = 0; i < reps; i++) {
      this.tone(
        spec.horn,
        t + i * (spec.hornDur + 0.07),
        spec.hornDur,
        type === "bus" || type === "truck" ? "sawtooth" : "square",
        0.09 * volume,
      );
      this.tone(
        spec.horn * 1.26,
        t + i * (spec.hornDur + 0.07),
        spec.hornDur,
        "square",
        0.05 * volume,
      );
    }
  }
  crash() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noise(t, 0.28, 0.5, 700);
    this.tone(70, t, 0.3, "sine", 0.5, -35);
  }
  coin() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(987, t, 0.09, "square", 0.08);
    this.tone(1318, t + 0.09, 0.16, "square", 0.08);
  }
  win() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [293.7, 370, 440, 587.3, 739.99].forEach((f, i) =>
      this.tone(f, t + i * 0.13, 0.32, "triangle", 0.18),
    );
  }
}
const audio = new AudioEngine();

/* ---------- Three.js scene ---------- */
const canvas = $("game") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: false,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.15)); // old-phone friendly
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc7d6dd);
scene.fog = new THREE.Fog(0xd8d2c2, 330, 1050);
const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 1600);
scene.add(new THREE.HemisphereLight(0xeaf6ff, 0xb99a68, 1.35));
const sun = new THREE.DirectionalLight(0xfff2d8, 2.2);
sun.position.set(-180, 320, 140);
sun.castShadow = true;
sun.shadow.mapSize.set(768, 768);
sun.shadow.camera.left = -160;
sun.shadow.camera.right = 160;
sun.shadow.camera.top = 160;
sun.shadow.camera.bottom = -160;
scene.add(sun, sun.target);
const matCache = new Map<string, THREE.MeshStandardMaterial>();
const mat = (c: number, r = 0.85) => {
  const k = c + "/" + r;
  if (!matCache.has(k))
    matCache.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: 0.05 }));
  return matCache.get(k)!;
};
const paint = (c: number) =>
  new THREE.MeshStandardMaterial({ color: c, roughness: 0.32, metalness: 0.35 });
const glassMat = new THREE.MeshStandardMaterial({
  color: 0x1b3548,
  roughness: 0.12,
  metalness: 0.65,
});
const chromeMat = new THREE.MeshStandardMaterial({
  color: 0xd9e2ea,
  roughness: 0.25,
  metalness: 0.85,
});
function canvasTex(
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D) => void,
  rx = 1,
  ry = 1,
) {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 1;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const noiseOn = (
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  n: number,
  cols: string[],
  a = 0.16,
) => {
  for (let i = 0; i < n; i++) {
    g.globalAlpha = a * (0.4 + Math.random());
    g.fillStyle = cols[i % cols.length];
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  g.globalAlpha = 1;
};
const asphaltTex = canvasTex(
  256,
  256,
  (g) => {
    g.fillStyle = "#34383e";
    g.fillRect(0, 0, 256, 256);
    noiseOn(g, 256, 256, 5200, ["#22262c", "#454b53", "#5a6068", "#2c3036"], 0.35);
    g.strokeStyle = "rgba(0,0,0,.25)";
    for (let i = 0; i < 7; i++) {
      g.beginPath();
      g.moveTo(Math.random() * 256, 0);
      g.lineTo(Math.random() * 256, 256);
      g.stroke();
    }
  },
  1,
  1,
);
const sandTex = canvasTex(
  256,
  256,
  (g) => {
    g.fillStyle = "#cdb287";
    g.fillRect(0, 0, 256, 256);
    noiseOn(g, 256, 256, 3600, ["#b99a68", "#e2cda2", "#a98a5c", "#d8bf92"], 0.3);
    for (let i = 0; i < 26; i++) {
      g.fillStyle = "rgba(120,105,70,.18)";
      g.beginPath();
      g.ellipse(
        Math.random() * 256,
        Math.random() * 256,
        14 + Math.random() * 34,
        6 + Math.random() * 14,
        Math.random() * 3,
        0,
        7,
      );
      g.fill();
    }
  },
  90,
  40,
);
const concreteTex = canvasTex(
  128,
  128,
  (g) => {
    g.fillStyle = "#b9b4a8";
    g.fillRect(0, 0, 128, 128);
    noiseOn(g, 128, 128, 1500, ["#9d988c", "#cfcabf", "#8f8a7e"], 0.28);
  },
  8,
  1,
);
function facadeTex(base: string, trim: string, seedN: number) {
  return canvasTex(256, 256, (g) => {
    g.fillStyle = base;
    g.fillRect(0, 0, 256, 256);
    noiseOn(g, 256, 256, 900, ["rgba(0,0,0,.5)", "rgba(255,255,255,.6)"], 0.07);
    for (let f = 0; f < 6; f++)
      for (let c = 0; c < 4; c++) {
        const x = 18 + c * 60,
          y = 14 + f * 41,
          lit = (f * 7 + c * 3 + seedN) % 5 === 0;
        g.fillStyle = trim;
        g.fillRect(x - 4, y + 24, 44, 5); // balcony slab
        g.fillStyle = "rgba(60,50,40,.55)";
        g.fillRect(x - 4, y + 14, 44, 3); // railing
        g.fillStyle = lit ? "#ffd98a" : "#24384a";
        g.fillRect(x, y, 36, 24);
        g.fillStyle = "rgba(255,255,255,.35)";
        g.fillRect(x + 3, y + 3, 12, 18);
        g.fillStyle = "#e8e8e8";
        if ((f + c + seedN) % 3 === 0) g.fillRect(x + 38, y + 8, 13, 13); // AC unit
      }
    g.fillStyle = "rgba(70,55,35,.35)";
    g.fillRect(0, 246, 256, 10);
  });
}
const brickFacade = new THREE.TextureLoader().load("/assets/facade-brick.webp");
brickFacade.wrapS = brickFacade.wrapT = THREE.RepeatWrapping;
brickFacade.colorSpace = THREE.SRGBColorSpace;
const skylineTex = new THREE.TextureLoader().load("/assets/skyline.webp");
skylineTex.wrapS = THREE.RepeatWrapping;
skylineTex.colorSpace = THREE.SRGBColorSpace;
const facades = [
  brickFacade,
  facadeTex("#d9b98a", "#b98f5f", 1),
  facadeTex("#c9a173", "#9c7448", 2),
  facadeTex("#e0cfa8", "#c2a878", 3),
  facadeTex("#b7c3c9", "#8fa3ad", 4),
  facadeTex("#d8a583", "#b07a55", 5),
];
const glassTex = canvasTex(
  256,
  128,
  (g) => {
    const gr = g.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, "#7fc4de");
    gr.addColorStop(0.5, "#2e6f8e");
    gr.addColorStop(1, "#17455e");
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = "rgba(230,245,255,.65)";
    g.lineWidth = 2;
    for (let x = 0; x <= 256; x += 32) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, 128);
      g.stroke();
    }
    for (let y = 0; y <= 128; y += 32) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(256, y);
      g.stroke();
    }
    g.fillStyle = "rgba(255,255,255,.28)";
    g.beginPath();
    g.moveTo(30, 128);
    g.lineTo(110, 0);
    g.lineTo(150, 0);
    g.lineTo(70, 128);
    g.fill();
  },
  3,
  1,
);
const stoneTex = canvasTex(
  256,
  256,
  (g) => {
    g.fillStyle = "#d3af76";
    g.fillRect(0, 0, 256, 256);
    noiseOn(g, 256, 256, 2200, ["#b9925a", "#e8cd9c", "#a37f4c"], 0.3);
    g.strokeStyle = "rgba(120,90,50,.5)";
    g.lineWidth = 2;
    for (let y = 0; y <= 256; y += 26) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(256, y);
      g.stroke();
    }
    for (let r = 0; r < 10; r++)
      for (let x = (r % 2) * 32; x <= 256; x += 64) {
        g.beginPath();
        g.moveTo(x, r * 26);
        g.lineTo(x, r * 26 + 26);
        g.stroke();
      }
  },
  4,
  4,
);
const containerTex = canvasTex(
  256,
  128,
  (g) => {
    g.fillStyle = "#dfe3e6";
    g.fillRect(0, 0, 256, 128);
    for (let x = 0; x < 256; x += 16) {
      g.fillStyle = "rgba(0,0,0,.16)";
      g.fillRect(x, 0, 6, 128);
      g.fillStyle = "rgba(255,255,255,.5)";
      g.fillRect(x + 7, 0, 3, 128);
    }
    noiseOn(g, 256, 128, 500, ["#9aa0a4", "#c8ced2"], 0.2);
  },
  2,
  1,
);
function signTexture(text: string) {
  return canvasTex(256, 112, (g) => {
    g.fillStyle = "#0a5c3f";
    g.fillRect(0, 0, 256, 112);
    g.strokeStyle = "#fff";
    g.lineWidth = 5;
    g.strokeRect(6, 6, 244, 100);
    g.fillStyle = "#fff";
    g.font = "bold 44px Cairo, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 128, 44);
    g.font = "bold 34px sans-serif";
    g.fillText("⬇  نزلة", 128, 86);
  });
}
const texMat = (t: THREE.Texture, r = 0.9) =>
  new THREE.MeshStandardMaterial({ map: t, roughness: r, metalness: 0.03 });
function box(w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0) {
  const rad = Math.min(0.09, Math.min(w, h, d) * 0.22);
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, rad), mat(c));
  m.position.set(x, y, z);
  m.castShadow = false;
  m.receiveShadow = true;
  return m;
}
function pbox(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) {
  const rad = Math.min(0.14, Math.min(w, h, d) * 0.3);
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, rad), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}
// Extruded side profile -> real car silhouette instead of stacked boxes
function profile(pts: [number, number][], width: number, m: THREE.Material) {
  const sh = new THREE.Shape();
  sh.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
  sh.closePath();
  const geo = new THREE.ExtrudeGeometry(sh, {
    depth: width - 0.16,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -(width - 0.16) / 2);
  const mesh = new THREE.Mesh(geo, m);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
function wheelUnit(r: number, wdt = 0.34) {
  const g = new THREE.Group();
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, wdt, 22), mat(0x15181c, 0.96));
  tire.rotation.x = Math.PI / 2;
  tire.castShadow = true;
  g.add(tire);
  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.58, r * 0.58, wdt + 0.03, 18),
    chromeMat,
  );
  rim.rotation.x = Math.PI / 2;
  g.add(rim);
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.2, r * 0.2, wdt + 0.08, 12),
    mat(0x22282f, 0.5),
  );
  cap.rotation.x = Math.PI / 2;
  g.add(cap);
  return g;
}
function blobShadow(w: number, d: number) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.03;
  return m;
}
function lamp(x: number, y: number, z: number, front: boolean, wdt = 0.44) {
  const m = pbox(
    0.14,
    0.24,
    wdt,
    new THREE.MeshStandardMaterial({
      color: front ? 0xfff6c8 : 0xb91c1c,
      emissive: front ? 0xffe9a0 : 0x7f1d1d,
      emissiveIntensity: front ? 0.9 : 0.7,
      roughness: 0.3,
    }),
    x,
    y,
    z,
  );
  return m;
}
function makeCar(color: string, accent: string, taxi = false) {
  const g = new THREE.Group(),
    body = new THREE.Color(color).getHex(),
    acc = new THREE.Color(accent).getHex();
  // sedan silhouette: long hood, sloped windshield, short deck
  g.add(
    profile(
      [
        [-2.25, 0.32],
        [-2.3, 0.78],
        [-1.9, 0.95],
        [0.9, 1.0],
        [1.95, 0.88],
        [2.45, 0.62],
        [2.5, 0.34],
      ],
      1.92,
      paint(body),
    ),
  );
  g.add(
    profile(
      [
        [-1.55, 0.96],
        [-1.25, 1.52],
        [-0.55, 1.66],
        [0.45, 1.62],
        [1.05, 1.0],
      ],
      1.68,
      glassMat,
    ),
  );
  g.add(pbox(1.55, 0.1, 1.6, paint(body), -0.42, 1.68, 0)); // roof
  for (const z of [0.86, -0.86]) {
    g.add(pbox(0.09, 0.62, 0.06, paint(body), -0.15, 1.3, z)); // B-pillar
    g.add(pbox(3.9, 0.14, 0.05, paint(acc), 0.05, 0.72, z * 1.13)); // side stripe
    g.add(pbox(0.05, 0.55, 0.03, mat(0x1f2937, 0.6), 0.55, 0.68, z * 1.14)); // door seam
    g.add(pbox(0.05, 0.55, 0.03, mat(0x1f2937, 0.6), -0.85, 0.68, z * 1.14));
    g.add(pbox(0.34, 0.07, 0.05, chromeMat, 0.28, 0.9, z * 1.14)); // handles
    g.add(pbox(0.34, 0.07, 0.05, chromeMat, -1.12, 0.9, z * 1.14));
    g.add(pbox(0.16, 0.24, 0.34, paint(body), 0.95, 1.18, z * 1.22)); // mirrors
    const arch = new THREE.Mesh(new THREE.CircleGeometry(0.55, 20), mat(0x101418, 0.95));
    arch.position.set(1.55, 0.46, z * 1.14);
    if (z < 0) arch.rotation.y = Math.PI;
    g.add(arch);
    const arch2 = arch.clone();
    arch2.position.x = -1.55;
    g.add(arch2);
  }
  g.add(pbox(0.34, 0.34, 1.86, mat(0x2b323b, 0.7), 2.42, 0.4, 0)); // bumpers
  g.add(pbox(0.34, 0.34, 1.86, mat(0x2b323b, 0.7), -2.32, 0.42, 0));
  g.add(pbox(0.1, 0.3, 1.05, mat(0x141a21, 0.45), 2.58, 0.62, 0)); // grille
  g.add(pbox(0.06, 0.3, 0.72, mat(0xf8fafc, 0.4), 2.6, 0.34, 0)); // plates
  g.add(pbox(0.06, 0.3, 0.72, mat(0xf8fafc, 0.4), -2.5, 0.5, 0));
  const wheels: THREE.Group[] = [];
  for (const [x, z] of [
    [1.55, 0.92],
    [1.55, -0.92],
    [-1.55, 0.92],
    [-1.55, -0.92],
  ]) {
    const w = wheelUnit(0.44);
    w.position.set(x, 0.44, z);
    g.add(w);
    wheels.push(w);
  }
  for (const z of [0.64, -0.64]) g.add(lamp(2.56, 0.68, z, true), lamp(-2.42, 0.74, z, false));
  if (taxi) {
    g.add(pbox(0.85, 0.3, 0.5, mat(0x111827, 0.5), -0.4, 1.92, 0));
    g.add(
      pbox(
        0.7,
        0.18,
        0.52,
        new THREE.MeshStandardMaterial({
          color: 0xfacc15,
          emissive: 0xa16207,
          emissiveIntensity: 0.5,
        }),
        -0.4,
        1.92,
        0,
      ),
    );
    g.add(pbox(4.5, 0.3, 1.96, paint(0x111827), 0, 0.42, 0)); // Cairo taxi black band
  }
  g.add(blobShadow(5.6, 2.7));
  g.userData.wheels = wheels;
  return g;
}

function makeVehicle(type: VehicleType, color: string, accent = "#1f2937") {
  if (type === "private" || type === "taxi") return makeCar(color, accent, type === "taxi");
  const g = new THREE.Group(),
    body = new THREE.Color(color).getHex(),
    acc = new THREE.Color(accent).getHex();
  const wheels: THREE.Group[] = [];
  const addWheel = (x: number, z: number, r = 0.48) => {
    const w = wheelUnit(r, 0.38);
    w.position.set(x, r, z);
    g.add(w);
    wheels.push(w);
  };
  const windowsRow = (
    n: number,
    x0: number,
    dx: number,
    y: number,
    z: number,
    w = 0.85,
    h = 0.66,
  ) => {
    for (let i = 0; i < n; i++) g.add(pbox(w, h, 0.06, glassMat, x0 - i * dx, y, z));
  };
  if (type === "tuktuk") {
    g.add(
      profile(
        [
          [-1.45, 0.3],
          [-1.5, 0.85],
          [0.55, 0.9],
          [1.35, 0.75],
          [1.6, 0.4],
        ],
        1.5,
        paint(body),
      ),
    );
    const canopy = new THREE.Mesh(
      new THREE.CylinderGeometry(0.92, 0.92, 1.7, 14, 1, true, 0, Math.PI),
      new THREE.MeshStandardMaterial({ color: acc, roughness: 0.75, side: THREE.DoubleSide }),
    );
    canopy.rotation.z = Math.PI / 2;
    canopy.rotation.y = Math.PI / 2;
    canopy.position.set(-0.55, 1.28, 0);
    canopy.castShadow = true;
    g.add(canopy);
    g.add(pbox(0.08, 0.85, 1.25, glassMat, 0.62, 1.35, 0)); // windshield
    g.add(pbox(1.15, 0.42, 1.3, mat(0x374151, 0.9), -0.75, 0.95, 0)); // bench
    g.add(pbox(0.55, 0.5, 0.8, mat(0x1f2937, 0.9), 0.35, 0.95, 0)); // driver saddle
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.95, 8), chromeMat);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(0.78, 1.25, 0);
    g.add(bar);
    g.add(lamp(1.62, 0.72, 0, true, 0.34));
    for (const z of [0.55, -0.55]) g.add(lamp(-1.52, 0.62, z, false, 0.3));
    addWheel(1.5, 0, 0.38);
    addWheel(-1.05, 0.8, 0.42);
    addWheel(-1.05, -0.8, 0.42);
    g.add(blobShadow(3.8, 2.4));
  } else if (type === "microbus") {
    // Egyptian microbus: boxy van, sloped nose, big windshield, sliding door
    g.add(
      profile(
        [
          [-2.7, 0.35],
          [-2.75, 2.2],
          [-2.45, 2.38],
          [1.7, 2.38],
          [2.55, 1.55],
          [2.85, 0.85],
          [2.8, 0.35],
        ],
        2.14,
        paint(body),
      ),
    );
    const shield = pbox(0.1, 1.05, 1.86, glassMat, 2.28, 1.82, 0);
    shield.rotation.z = -0.62;
    g.add(shield);
    for (const z of [1.09, -1.09]) {
      windowsRow(4, 1.25, 1.08, 1.78, z, 0.88, 0.72);
      g.add(pbox(5.35, 0.4, 0.05, paint(acc), 0, 0.78, z));
      g.add(pbox(0.06, 1.5, 0.04, mat(0x374151, 0.6), 0.15, 1.25, z * 1.01)); // sliding-door seam
      g.add(pbox(0.2, 0.34, 0.1, mat(0x111827, 0.6), 2.45, 1.62, z * 1.16)); // mirrors
    }
    g.add(pbox(0.3, 0.36, 2.1, mat(0x2b323b, 0.7), 2.82, 0.45, 0));
    g.add(pbox(0.3, 0.36, 2.1, mat(0x2b323b, 0.7), -2.78, 0.45, 0));
    g.add(pbox(0.08, 0.34, 1.15, mat(0x141a21, 0.5), 2.9, 0.78, 0));
    g.add(pbox(0.06, 0.32, 0.78, mat(0xf8fafc, 0.4), 2.94, 0.42, 0));
    g.add(pbox(0.06, 0.32, 0.78, mat(0xf8fafc, 0.4), -2.92, 0.55, 0));
    for (const z of [0.72, -0.72])
      g.add(lamp(2.9, 0.92, z, true, 0.5), lamp(-2.84, 1.0, z, false, 0.4));
    addWheel(1.9, 1.0);
    addWheel(1.9, -1.0);
    addWheel(-1.9, 1.0);
    addWheel(-1.9, -1.0);
    g.add(blobShadow(6.6, 3.1));
  } else if (type === "bus") {
    g.add(
      profile(
        [
          [-4.35, 0.4],
          [-4.4, 2.85],
          [-4.05, 3.05],
          [3.6, 3.05],
          [4.35, 2.5],
          [4.45, 0.9],
          [4.4, 0.4],
        ],
        2.44,
        paint(body),
      ),
    );
    const shield = pbox(0.1, 1.25, 2.14, glassMat, 4.12, 2.18, 0);
    shield.rotation.z = -0.28;
    g.add(shield);
    g.add(
      pbox(
        0.08,
        0.42,
        1.7,
        new THREE.MeshStandardMaterial({
          color: 0x111827,
          emissive: 0xf59e0b,
          emissiveIntensity: 0.55,
        }),
        4.34,
        2.86,
        0,
      ),
    ); // destination board
    for (const z of [1.24, -1.24]) {
      windowsRow(6, 3.0, 1.24, 2.25, z, 1.04, 0.85);
      g.add(pbox(8.7, 0.55, 0.05, paint(acc), 0, 0.95, z));
      g.add(pbox(0.95, 1.95, 0.05, glassMat, 3.55, 1.35, z)); // entry door glass
      g.add(pbox(0.2, 0.4, 0.1, mat(0x111827, 0.6), 4.3, 2.2, z * 1.14));
    }
    g.add(pbox(0.32, 0.42, 2.4, mat(0x2b323b, 0.7), 4.45, 0.5, 0));
    g.add(pbox(0.32, 0.42, 2.4, mat(0x2b323b, 0.7), -4.45, 0.5, 0));
    for (const z of [0.82, -0.82])
      g.add(lamp(4.52, 1.05, z, true, 0.55), lamp(-4.5, 1.15, z, false, 0.45));
    addWheel(3.15, 1.14, 0.58);
    addWheel(3.15, -1.14, 0.58);
    addWheel(-3.0, 1.14, 0.58);
    addWheel(-3.0, -1.14, 0.58);
    g.add(blobShadow(10.2, 3.6));
  } else {
    // truck: cab-over with windshield + corrugated container
    g.add(
      profile(
        [
          [2.05, 0.4],
          [2.1, 2.75],
          [2.5, 2.95],
          [3.9, 2.9],
          [4.35, 1.9],
          [4.4, 0.5],
        ],
        2.36,
        paint(body),
      ),
    );
    const shield = pbox(0.1, 1.15, 2.05, glassMat, 4.12, 2.25, 0);
    shield.rotation.z = -0.3;
    g.add(shield);
    for (const z of [1.2, -1.2]) {
      g.add(pbox(1.15, 0.8, 0.06, glassMat, 3.25, 2.3, z));
      g.add(pbox(0.2, 0.42, 0.1, mat(0x111827, 0.6), 4.25, 2.25, z * 1.16));
      g.add(pbox(0.06, 1.7, 0.04, mat(0x1f2937, 0.6), 2.75, 1.55, z * 1.01));
    }
    const cont = pbox(5.9, 2.7, 2.5, texMat(containerTex, 0.65), -1.15, 1.85, 0);
    g.add(cont);
    g.add(pbox(5.94, 0.42, 2.54, paint(acc), -1.15, 0.72, 0));
    g.add(pbox(0.34, 0.45, 2.35, mat(0x2b323b, 0.7), 4.42, 0.5, 0));
    g.add(pbox(0.1, 0.5, 1.4, mat(0x141a21, 0.5), 4.48, 1.05, 0));
    for (const z of [0.8, -0.8])
      g.add(lamp(4.5, 0.95, z, true, 0.52), lamp(-4.16, 0.85, z, false, 0.42));
    addWheel(3.4, 1.14, 0.58);
    addWheel(3.4, -1.14, 0.58);
    addWheel(-2.75, 1.18, 0.6);
    addWheel(-2.75, -1.18, 0.6);
    addWheel(-1.4, 1.18, 0.6);
    addWheel(-1.4, -1.18, 0.6);
    g.add(blobShadow(10.4, 3.7));
  }
  g.userData.wheels = wheels;
  return g;
}
const WORLD_END = 4300,
  ROAD_HALF = 95,
  BAY = { x: 3820, y: 0 };
let level: Level = LEVELS[0],
  world = new THREE.Group(),
  traffic: {
    g: THREE.Group;
    x: number;
    lane: number;
    laneTarget: number;
    speed: number;
    baseSpeed: number;
    type: VehicleType;
    phase: number;
    stopUntil: number;
    nextHonk: number;
  }[] = [],
  pedestrians: { g: THREE.Group; x: number; y: number; dir: number }[] = [],
  cones: { x: number; y: number }[] = [];
const playerCarState: CarState = { x: 180, y: 520, angle: 0, speed: 0, steer: 0 };
let player = makeVehicle("private", "#f4f6f8", "#2563eb");
scene.add(player);
const seeded = (n: number) => {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
};
function ribbon(width: number, color: number, y: number, offset = 0, tex?: THREE.Texture) {
  const pts: THREE.Vector3[] = [],
    idx: number[] = [],
    uvs: number[] = [];
  let vi = 0;
  for (let x = -200; x <= WORLD_END; x += 50) {
    const cy = roadCenterY(x, level.curve),
      dy = (roadCenterY(x + 10, level.curve) - roadCenterY(x - 10, level.curve)) / 20;
    const inv = 1 / Math.hypot(1, dy),
      nx = -dy * inv,
      ny = inv;
    pts.push(
      new THREE.Vector3(x + nx * (offset - width / 2), y, -(cy + ny * (offset - width / 2))),
      new THREE.Vector3(x + nx * (offset + width / 2), y, -(cy + ny * (offset + width / 2))),
    );
    uvs.push(x / 55, 0, x / 55, width / 55);
    if (vi >= 2) idx.push(vi - 2, vi - 1, vi, vi - 1, vi + 1, vi);
    vi += 2;
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  geo.setIndex(idx);
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  const mm = tex ? texMat(tex, 0.97) : mat(color, 0.96);
  mm.side = THREE.DoubleSide;
  const m = new THREE.Mesh(geo, mm);
  m.receiveShadow = true;
  return m;
}
function buildWorld(lv: Level) {
  level = lv;
  scene.remove(world);
  world = new THREE.Group();
  traffic = [];
  cones = [];
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_END + 900, 1900), texMat(sandTex, 1));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(WORLD_END / 2, -0.08, -520);
  ground.receiveShadow = true;
  world.add(ground);
  // Photoreal Cairo skyline backdrop (generated from real Ring Road photos), both sides
  for (const side of [-1, 1])
    for (let bx = 200; bx < WORLD_END + 1200; bx += 1150) {
      const bp = new THREE.Mesh(
        new THREE.PlaneGeometry(2600, 430),
        new THREE.MeshBasicMaterial({ map: skylineTex, fog: false, side: THREE.DoubleSide }),
      );
      bp.position.set(bx, 185, -(roadCenterY(bx, lv.curve) + side * 470));
      if (side > 0) bp.rotation.y = Math.PI;
      world.add(bp);
    }
  // gradient sky dome, sun glow, soft clouds
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1450, 20, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(lv.night ? 0x0d1830 : 0x8fb4c4) },
        mid: { value: new THREE.Color(lv.night ? 0x1d2f52 : 0xc7d6dd) },
        bot: { value: new THREE.Color(lv.night ? 0x2c3a55 : 0xf2e3c2) },
      },
      vertexShader:
        "varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
      fragmentShader:
        "uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP; void main(){ float h=normalize(vP).y; vec3 c=h>0.18?mix(mid,top,smoothstep(0.18,0.75,h)):mix(bot,mid,smoothstep(-0.08,0.18,h)); gl_FragColor=vec4(c,1.0); }",
    }),
  );
  sky.position.set(WORLD_END / 2, 0, -520);
  world.add(sky);
  const cloudTex = canvasTex(256, 128, (g) => {
    g.clearRect(0, 0, 256, 128);
    for (let i = 0; i < 26; i++) {
      const x = 40 + Math.random() * 176,
        y = 52 + Math.random() * 30,
        r = 16 + Math.random() * 26;
      const gr = g.createRadialGradient(x, y, 2, x, y, r);
      gr.addColorStop(0, "rgba(255,255,255,.85)");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fill();
    }
  });
  for (let i = 0; i < 8; i++) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: cloudTex,
        transparent: true,
        opacity: lv.night ? 0.25 : 0.9,
        depthWrite: false,
        fog: false,
      }),
    );
    sp.position.set(
      i * 300 + seeded(i + 7) * 180,
      330 + seeded(i + 3) * 150,
      -520 + (seeded(i + 11) - 0.5) * 1500,
    );
    sp.scale.set(340 + seeded(i) * 260, 110 + seeded(i + 5) * 60, 1);
    world.add(sp);
  }
  world.add(ribbon(ROAD_HALF * 2 + 26, 0xb8a888, 0.01, 0, concreteTex)); // shoulder
  world.add(ribbon(ROAD_HALF * 2, 0x33383f, 0.04, 0, asphaltTex)); // asphalt
  world.add(ribbon(3, 0xf8fafc, 0.07, -ROAD_HALF + 5), ribbon(3, 0xf8fafc, 0.07, ROAD_HALF - 5));
  for (const lane of [-47, 0, 47])
    for (let x = 0; x < WORLD_END - 300; x += 96) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(44, 2.6), mat(0xfde68a, 0.7));
      dash.rotation.x = -Math.PI / 2;
      dash.rotation.z = Math.atan2(
        roadCenterY(x + 20, lv.curve) - roadCenterY(x - 20, lv.curve),
        40,
      );
      dash.position.set(x, 0.08, -(roadCenterY(x, lv.curve) + lane));
      world.add(dash);
    }
  // guardrails + posts
  for (const side of [-1, 1]) {
    world.add(ribbon(2.2, 0xcbd5e1, 1.05, side * (ROAD_HALF + 11)));
    for (let x = 0; x < WORLD_END; x += 110) {
      const p = box(
        0.5,
        1.15,
        0.5,
        0x94a3b8,
        x,
        0.55,
        -(roadCenterY(x, lv.curve) + side * (ROAD_HALF + 11)),
      );
      world.add(p);
      world.add(
        box(
          1.4,
          0.7,
          0.4,
          x % 220 === 0 ? 0xdc2626 : 0xf8fafc,
          x,
          1.35,
          -(roadCenterY(x, lv.curve) + side * (ROAD_HALF + 9.6)),
        ),
      );
    }
  }
  world.add(ribbon(34, 0x991b1b, 0.055, -ROAD_HALF + 20)); // BRT lane, leftmost, forbidden
  world.add(ribbon(2.5, 0xfacc15, 0.075, -ROAD_HALF + 38));
  pedestrians = [];
  [1150, 2150, 3150].forEach((sx, si) => {
    const sy = roadCenterY(sx, lv.curve) + ROAD_HALF - 18;
    const zone = new THREE.Mesh(
      new THREE.PlaneGeometry(190, 38),
      new THREE.MeshStandardMaterial({
        color: 0x22c55e,
        transparent: true,
        opacity: 0.4,
        emissive: 0x16a34a,
        emissiveIntensity: 0.5,
      }),
    );
    zone.rotation.x = -Math.PI / 2;
    zone.position.set(sx, 0.1, -sy);
    zone.name = `stop-${si}`;
    world.add(zone);
    for (let st = 0; st < 5; st++)
      world.add(
        box(26, 1.1 + st * 1.1, 5, 0x9ca3af, sx + 72, 0.6 + st * 0.55, -(sy + 24 + st * 5)),
      );
    const sign = new THREE.Mesh(
      new RoundedBoxGeometry(21, 9.5, 0.6, 1, 0.3),
      texMat(signTexture("نزلة"), 0.6),
    );
    sign.position.set(sx - 95, 12, -(sy + 16));
    world.add(sign);
    world.add(box(0.6, 9, 0.6, 0x64748b, sx - 102, 4.5, -(sy + 16)));
    world.add(box(0.6, 9, 0.6, 0x64748b, sx - 88, 4.5, -(sy + 16)));
    for (let pi = 0; pi < 3; pi++) {
      const pg = new THREE.Group(),
        pc = [0x2563eb, 0xdc2626, 0x111827][pi];
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(1.5, 3.4, 3, 8), mat(pc));
      torso.position.y = 4.6;
      pg.add(torso);
      const head = new THREE.Mesh(new THREE.SphereGeometry(1.25, 10, 8), mat(0xc98f5f));
      head.position.y = 8.4;
      pg.add(head);
      const hair = new THREE.Mesh(
        new THREE.SphereGeometry(1.3, 10, 6, 0, Math.PI * 2, 0, 1.5),
        mat(0x1c1410, 0.95),
      );
      hair.position.y = 8.55;
      pg.add(hair);
      for (const lx of [0.75, -0.75]) {
        const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.55, 2.6, 3, 7), mat(0x2f3a4a));
        leg.position.set(lx, 1.9, 0);
        pg.add(leg);
        const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 2.4, 3, 7), mat(pc));
        arm.position.set(lx * 2.1, 5.2, 0);
        arm.rotation.z = lx > 0 ? 0.35 : -0.35;
        pg.add(arm);
      }
      pg.position.set(sx + 55 + pi * 14, 0, -(sy + 42));
      world.add(pg);
      pedestrians.push({ g: pg, x: sx + 55 + pi * 14, y: sy + 42, dir: -1 });
    }
  });
  if (lv.diversion)
    for (let i = 0; i < 16; i++) {
      const cx = 1650 + i * 46,
        cy = roadCenterY(cx, lv.curve) + 42 - i * 2.2;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(2.4, 6, 12), mat(0xf97316));
      cone.position.set(cx, 3, -cy);
      world.add(cone);
      cones.push({ x: cx, y: cy });
      if (i % 4 === 0) world.add(box(20, 5, 1.2, 0xf8fafc, cx, 2.5, -(cy + 7)));
    }

  // Landmark scenery per real segment (original low-poly, inspiration only)
  const sideY = (x: number, side: number, dist: number) =>
    roadCenterY(x, lv.curve) + side * (ROAD_HALF + dist);
  const pyramid = (x: number, side: number, scale: number) => {
    const py = new THREE.Mesh(
      new THREE.ConeGeometry(150 * scale, 190 * scale, 4),
      texMat(stoneTex, 1),
    );
    py.rotation.y = Math.PI / 4;
    py.position.set(x, 95 * scale, -sideY(x, side, 430));
    world.add(py);
  };
  const nile = (x: number) => {
    const river = new THREE.Mesh(
      new THREE.PlaneGeometry(1500, 330),
      new THREE.MeshStandardMaterial({ color: 0x2e7fa8, roughness: 0.25, metalness: 0.1 }),
    );
    river.rotation.x = -Math.PI / 2;
    river.position.set(x, 0.02, -sideY(x, -1, 330));
    world.add(river);
    for (let i = 0; i < 5; i++) {
      const fx = x - 520 + i * 260,
        fy = sideY(fx, -1, 300 + seeded(i + 7) * 90);
      const hull = box(46, 5, 9, 0x7c4a21, fx, 2.5, -fy);
      world.add(hull);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 42, 6), mat(0x5b3a1e));
      mast.position.set(fx, 24, -fy);
      world.add(mast);
      const sail = new THREE.Mesh(new THREE.ConeGeometry(17, 38, 3), mat(0xf8fafc));
      sail.position.set(fx + 8, 25, -fy);
      sail.rotation.z = 0.35;
      world.add(sail);
    }
  };
  const tower = (x: number) => {
    const ty = sideY(x, -1, 390);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(9, 17, 250, 10), mat(0xc9a37e));
    shaft.position.set(x, 125, -ty);
    world.add(shaft);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(24, 17, 34, 10), mat(0x8a6d4f));
    top.position.set(x, 266, -ty);
    world.add(top);
  };
  const mall = (x: number) => {
    const my = sideY(x, 1, 260);
    const mallBody = new THREE.Mesh(
      new RoundedBoxGeometry(360, 62, 150, 1, 1),
      texMat(glassTex, 0.35),
    );
    mallBody.position.set(x, 31, -my);
    world.add(mallBody, box(370, 12, 160, 0x0ea5e9, x, 68, -my));
    for (let i = 0; i < 8; i++)
      world.add(box(30, 34, 4, 0x164e63, x - 150 + i * 43, 30, -(my - 77)));
  };
  const toll = (x: number) => {
    for (const side of [-1, 1]) world.add(box(5, 52, 5, 0x64748b, x, 26, -sideY(x, side, 8)));
    world.add(box(7, 13, ROAD_HALF * 2 + 30, 0x0b6b4a, x, 54, -roadCenterY(x, lv.curve)));
    for (const lane of [-62, -21, 21, 62])
      world.add(box(34, 9, 10, 0xfacc15, x + 28, 4.5, -(roadCenterY(x, lv.curve) + lane)));
  };
  const metro = (x: number) => {
    for (let i = 0; i < 9; i++)
      world.add(box(7, 58, 7, 0x9ca3af, x - 520 + i * 130, 29, -sideY(x - 520 + i * 130, 1, 120)));
    world.add(box(1120, 7, 24, 0xb6bec7, x, 62, -sideY(x, 1, 120)));
    const train = box(300, 24, 21, 0xdc2626, x + 120, 78, -sideY(x, 1, 120));
    world.add(train);
    for (let i = 0; i < 7; i++)
      world.add(box(32, 11, 22, 0x16232e, x + 10 + i * 42, 82, -sideY(x, 1, 120)));
  };
  const factories = (x: number) => {
    for (let i = 0; i < 4; i++) {
      const fx = x - 300 + i * 200,
        fy = sideY(fx, 1, 300);
      const fac = new THREE.Mesh(
        new RoundedBoxGeometry(130, 52, 110, 1, 0.6),
        texMat(facades[(i + 2) % facades.length], 0.95),
      );
      fac.position.set(fx, 26, -fy);
      world.add(fac);
      const chim = new THREE.Mesh(new THREE.CylinderGeometry(11, 15, 150, 10), mat(0xa8a29e));
      chim.position.set(fx + 42, 75, -fy);
      world.add(chim);
      const smoke = new THREE.Mesh(
        new THREE.SphereGeometry(24, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0xe5e7eb, transparent: true, opacity: 0.55 }),
      );
      smoke.position.set(fx + 58, 168, -fy);
      world.add(smoke);
    }
  };
  const cableBridge = (x: number) => {
    const by = roadCenterY(x, lv.curve);
    world.add(box(10, 260, 10, 0xe5e7eb, x, 130, -by));
    for (const dx of [-260, -170, -85, 85, 170, 260]) {
      const len = Math.hypot(dx, 235);
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, len, 5), mat(0xf8fafc));
      cable.position.set(x + dx / 2, 135, -by);
      cable.rotation.z = Math.atan2(dx, 235);
      world.add(cable);
    }
  };
  const minaret = (x: number, side: number) => {
    const my = sideY(x, side, 210);
    world.add(box(52, 34, 52, 0xe7d8b7, x, 17, -my));
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(24, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      mat(0x0f766e),
    );
    dome.position.set(x, 34, -my);
    world.add(dome);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(4, 6, 120, 8), mat(0xe7d8b7));
    shaft.position.set(x + 38, 60, -my);
    world.add(shaft);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(8, 26, 8), mat(0x0f766e));
    cap.position.set(x + 38, 133, -my);
    world.add(cap);
  };
  if (lv.id === 1) {
    nile(1500);
    tower(2300);
    mall(3250);
    minaret(800, 1);
  }
  if (lv.id === 2) {
    mall(1200);
    minaret(2300, -1);
    toll(3300);
  }
  if (lv.id === 3) {
    toll(1500);
    metro(2700);
  }
  if (lv.id === 4) {
    metro(1600);
    minaret(2900, 1);
  }
  if (lv.id === 5) {
    factories(1800);
    toll(3200);
  }
  if (lv.id === 6) {
    nile(1700);
    cableBridge(2200);
    pyramid(3500, -1, 0.75);
  }
  if (lv.id === 7) {
    pyramid(1500, 1, 1);
    pyramid(1900, 1, 0.72);
    minaret(3000, -1);
  }
  if (lv.id === 8) {
    pyramid(1200, -1, 0.9);
    nile(3000);
    tower(3600);
  }
  scene.background = new THREE.Color(lv.night ? 0x16233d : 0x9fd3e8);
  scene.fog = new THREE.Fog(lv.night ? 0x1e2c47 : 0xcfe4ec, 420, 1250);
  // city blocks, palms, lights, green signs (no text)
  for (let i = 0; i < 72; i++) {
    const x = -100 + i * 62 + seeded(i) * 26,
      side = i % 2 ? 1 : -1,
      dist = ROAD_HALF + 62 + seeded(i + 9) * 190;
    const y = roadCenterY(x, lv.curve) + side * dist,
      h = 34 + seeded(i + 3) * 88;
    const bw = 42 + seeded(i + 5) * 36;
    const b = new THREE.Mesh(new RoundedBoxGeometry(bw, h, 34, 1, 0.4), texMat(brickFacade, 0.95));
    b.position.set(x, h / 2, -y);
    b.receiveShadow = true;
    world.add(b);
    if (i % 3 === 0) world.add(box(7, 6, 7, 0x334155, x + bw / 4, h + 5, -y)); // rooftop water tank
    if (i % 4 === 0) {
      const dish = new THREE.Mesh(new THREE.CircleGeometry(4.2, 14), mat(0xe5e7eb, 0.6));
      dish.position.set(x - bw / 4, h + 6, -y + (side > 0 ? -14 : 14));
      dish.rotation.x = -0.7;
      world.add(dish);
    }
    world.add(
      box(
        b.geometry.parameters.width + 3,
        2.4,
        b.geometry.parameters.depth + 3,
        0x8a6d4f,
        x,
        h + 1,
        -y,
      ),
    );
  }
  for (let i = 0; i < 38; i++) {
    const x = i * 118 + seeded(i + 40) * 30,
      side = i % 2 ? 1 : -1,
      y = roadCenterY(x, lv.curve) + side * (ROAD_HALF + 34);
    for (let seg = 0; seg < 3; seg++) {
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42 - seg * 0.07, 0.55 - seg * 0.07, 4.6, 7),
        mat(0x7d6248, 1),
      );
      trunk.position.set(x + seg * seg * 0.35, 2.3 + seg * 4.3, -y);
      trunk.rotation.z = -0.09 * seg;
      world.add(trunk);
    }
    const topX = x + 1.4;
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      const leaf = new THREE.Mesh(
        new THREE.ConeGeometry(0.85, 10.5, 5),
        mat(k % 2 ? 0x2f7d4f : 0x3d995f, 0.95),
      );
      leaf.scale.z = 0.28;
      leaf.position.set(
        topX + Math.cos(a) * 3.6,
        14.6 - Math.abs(Math.sin(k * 2.3)) * 1.2,
        -y + Math.sin(a) * 3.6,
      );
      leaf.rotation.z = Math.cos(a) * 1.25;
      leaf.rotation.x = -Math.sin(a) * 1.25;
      world.add(leaf);
    }
    const dates = new THREE.Mesh(new THREE.SphereGeometry(1.15, 8, 7), mat(0xd97706, 0.9));
    dates.position.set(topX, 12.6, -y);
    world.add(dates);
  }
  for (let x = 240; x < WORLD_END; x += 360)
    for (const side of [-1, 1]) {
      const y = roadCenterY(x, lv.curve) + side * (ROAD_HALF + 20);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 15, 8), mat(0x475569));
      pole.position.set(x, 7.5, -y);
      world.add(pole);
      world.add(box(0.4, 0.4, 7, 0x475569, x, 15, -y + side * 3));
      const sign = new THREE.Mesh(
        new RoundedBoxGeometry(19, 8.5, 0.5, 1, 0.25),
        texMat(signTexture(side > 0 ? "الدائري" : "نزلة"), 0.6),
      );
      sign.position.set(x + 130, 11.5, -(roadCenterY(x + 130, lv.curve) - side * (ROAD_HALF + 24)));
      world.add(sign);
      world.add(box(0.55, 8, 0.55, 0x64748b, x + 124, 4, sign.position.z));
      world.add(box(0.55, 8, 0.55, 0x64748b, x + 136, 4, sign.position.z));
    }
  // rest-stop parking lot at the exit
  BAY.y = roadCenterY(BAY.x, lv.curve) + ROAD_HALF + 150;
  const lot = new THREE.Mesh(new THREE.PlaneGeometry(560, 330), texMat(asphaltTex, 0.97));
  lot.rotation.x = -Math.PI / 2;
  lot.position.set(BAY.x, 0.05, -BAY.y);
  lot.receiveShadow = true;
  world.add(lot);
  const ramp = ribbon(58, 0x33383f, 0.045, ROAD_HALF + 55, asphaltTex);
  world.add(ramp);
  for (let i = -3; i <= 3; i++) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(3, 120), mat(0xf8fafc, 0.7));
    line.rotation.x = -Math.PI / 2;
    line.position.set(BAY.x + i * 62, 0.09, -(BAY.y + 72));
    world.add(line);
  }
  const target = new THREE.Mesh(
    new THREE.PlaneGeometry(lv.bay * 0.62, 112),
    new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.42,
      emissive: 0x16a34a,
      emissiveIntensity: 0.55,
    }),
  );
  target.rotation.x = -Math.PI / 2;
  target.position.set(BAY.x, 0.12, -(BAY.y + 72));
  target.name = "target";
  world.add(target);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(24, 1.1, 8, 40),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xf59e0b, emissiveIntensity: 0.9 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.set(BAY.x, 2, -(BAY.y + 72));
  ring.name = "ring";
  world.add(ring);
  for (const dx of [-186, -124, 124, 186]) {
    const parked = makeCar(
      ["#94a3b8", "#7c3aed", "#0ea5e9", "#f97316"][Math.abs(dx) % 4],
      "#111827",
    );
    parked.position.set(BAY.x + dx, 0, -(BAY.y + 72));
    parked.rotation.y = Math.PI / 2;
    parked.scale.setScalar(7.2);
    world.add(parked);
  }
  // traffic: Egyptian street mix, each type with its own behaviour
  const mix: VehicleType[] = [
    "private",
    "taxi",
    "microbus",
    "tuktuk",
    "private",
    "bus",
    "microbus",
    "truck",
    "taxi",
    "tuktuk",
    "private",
    "microbus",
    "truck",
    "bus",
    "taxi",
  ];
  const colors: Record<VehicleType, string[]> = {
    private: ["#e2e8f0", "#38bdf8", "#334155", "#f8fafc"],
    taxi: ["#f8fafc"],
    tuktuk: ["#111827", "#16a34a", "#eab308"],
    microbus: ["#f8fafc", "#fef3c7"],
    bus: ["#0ea5e9", "#22c55e"],
    truck: ["#dc2626", "#2563eb", "#f97316"],
  };
  for (let i = 0; i < lv.traffic; i++) {
    const type = mix[i % mix.length];
    const g = makeVehicle(
      type,
      colors[type][i % colors[type].length],
      type === "taxi" ? "#111827" : "#0ea5e9",
    );
    g.scale.setScalar(7.2);
    const lane =
      type === "bus"
        ? -8
        : type === "truck"
          ? 62
          : type === "tuktuk"
            ? 62
            : [-38, -4, 30, 62][i % 4];
    traffic.push({
      g,
      type,
      x: 750 + i * (2900 / Math.max(1, lv.traffic)) + seeded(i + 80) * 160,
      lane,
      laneTarget: lane,
      speed: VEHICLES[type].speed,
      baseSpeed: VEHICLES[type].speed * (0.9 + seeded(i + 90) * 0.25),
      phase: seeded(i + 33) * 6.28,
      stopUntil: 0,
      nextHonk: 4 + seeded(i + 44) * 14,
    });
    world.add(g);
  }
  const coneG = new THREE.ConeGeometry(2.4, 6, 12);
  for (let i = 0; i < lv.cones; i++) {
    const x = 650 + i * (2850 / lv.cones) + seeded(i + 120) * 90,
      y = roadCenterY(x, lv.curve) + [-70, -35, 35, 70][i % 4];
    const c = new THREE.Mesh(coneG, mat(0xf97316));
    c.position.set(x, 3, -y);

    world.add(c);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.95, 1.2, 12), mat(0xffffff));
    band.position.set(x, 3.1, -y);
    world.add(band);
    world.add(box(4.4, 0.5, 4.4, 0xc2410c, x, 0.25, -y));
    cones.push({ x, y });
  }
  world.traverse((o) => {
    o.userData.cullX = o.position.x;
  });
  scene.add(world);
}
function refreshPlayer() {
  scene.remove(player);
  const c = CARS.find((v) => v.id === save.car) || CARS[0];
  player = makeVehicle(c.type, c.color, c.accent);
  player.scale.setScalar(7.2);
  scene.add(player);
}
refreshPlayer();
buildWorld(LEVELS[0]);

/* ---------- UI ---------- */
function toast(msg: string) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  setTimeout(() => (t.hidden = true), 1700);
}
function renderMenu() {
  $("stats").innerHTML =
    `<img class="ui-icon" src="/assets/icons/coins.png" alt="" />${save.coins}`;
  $("levels").innerHTML = LEVELS.map(
    (l, i) =>
      `<button class="card" data-level="${i}" ${i >= save.unlocked ? "disabled" : ""}>${l.id}. ${l.name}<small>${"★".repeat(save.stars[l.id] || 0)}${"☆".repeat(3 - (save.stars[l.id] || 0))} · ${l.scene}</small></button>`,
  ).join("");
  $("garage").innerHTML = CARS.map(
    (c) =>
      `<button class="card ${save.car === c.id ? "selected" : ""}" data-car="${c.id}"><span class="swatch" style="background:${c.color}"></span>${c.name}<small>${save.cars.includes(c.id) ? (save.car === c.id ? "مختارة" : "اخترها") : `${c.price} عملة`}</small></button>`,
  ).join("");
  document
    .querySelectorAll("[data-level]")
    .forEach((b) =>
      b.addEventListener("click", () => startLevel(Number((b as HTMLElement).dataset.level))),
    );
  document.querySelectorAll("[data-car]").forEach((b) =>
    b.addEventListener("click", () => {
      audio.start();
      const c = CARS.find((v) => v.id === (b as HTMLElement).dataset.car)!;
      if (!save.cars.includes(c.id)) {
        if (save.coins < c.price) return toast("العملات مش كفاية");
        save.coins -= c.price;
        save.cars.push(c.id);
        audio.coin();
      }
      save.car = c.id;
      persist();
      refreshPlayer();
      renderMenu();
    }),
  );
}
function startLevel(i: number) {
  audio.start();
  current = i;
  buildWorld(LEVELS[i]);
  refreshPlayer();
  Object.assign(playerCarState, {
    x: 180,
    y: roadCenterY(180, level.curve) - 21,
    angle: Math.atan2(roadCenterY(260, level.curve) - roadCenterY(180, level.curve), 80),
    speed: 0,
    steer: 0,
  });
  timeLeft = level.time;
  stopIndex = 0;
  satisfaction = 100;
  brtTimer = 0;
  damage = 0;
  parkTimer = 0;
  playing = true;
  $("menu").hidden = true;
  $("result").hidden = true;
  $("controls").hidden = false;
  $("objective").hidden = false;
  toast(`راكب نازل ${level.stops[0]}… على جنب يا أسطى`);
}
function showMenu() {
  playing = false;
  audio.engine(0, false);
  $("menu").hidden = false;
  $("result").hidden = true;
  $("controls").hidden = true;
  $("objective").hidden = true;
  renderMenu();
}
function finish() {
  playing = false;
  audio.engine(0, false);
  audio.win();
  const stars = starsFor(timeLeft, damage),
    reward = 60 + stars * 40 + Math.max(0, Math.floor(timeLeft));
  save.coins += reward;
  save.stars[level.id] = Math.max(save.stars[level.id] || 0, stars);
  save.unlocked = Math.min(LEVELS.length, Math.max(save.unlocked, current + 2));
  persist();
  $("resultTitle").textContent = "ركنت صح!";
  $("stars").textContent = "★".repeat(stars) + "☆".repeat(3 - stars);
  $("resultText").textContent =
    `خبطات ${damage} · رضا الركاب ${satisfaction}% · كسبت ${reward} عملة`;
  $("controls").hidden = true;
  $("objective").hidden = true;
  $("result").hidden = false;
  ($("nextBtn") as HTMLButtonElement).disabled = current >= LEVELS.length - 1;
  renderMenu();
}
$("camBtn").addEventListener("click", () => {
  camMode = (camMode + 1) % 3;
  toast(["كاميرا مطاردة", "كاميرا عالية", "كاميرا الكبوت"][camMode]);
});
$("retryBtn").addEventListener("click", () => startLevel(current));
$("nextBtn").addEventListener("click", () => startLevel(Math.min(LEVELS.length - 1, current + 1)));
$("menuBtn").addEventListener("click", showMenu);
$("pauseBtn").addEventListener("click", showMenu);
$("soundBtn").innerHTML =
  `<img class="ui-icon" src="/assets/icons/sound.png" alt="" />${save.sound ? "الصوت: شغال" : "الصوت: مقفول"}`;
$("soundBtn").addEventListener("click", () => {
  save.sound = !save.sound;
  persist();
  audio.start();
  audio.setMuted(!save.sound);
  $("soundBtn").innerHTML =
    `<img class="ui-icon" src="/assets/icons/sound.png" alt="" />${save.sound ? "الصوت: شغال" : "الصوت: مقفول"}`;
});
$("hornBtn").addEventListener("pointerdown", (e) => {
  e.preventDefault();
  audio.start();
  audio.hornFor((CARS.find((v) => v.id === save.car) || CARS[0]).type);
});
function bind(id: string, key: "gas" | "brake" | "left" | "right") {
  const el = $(id);
  const on = (e: Event) => {
    e.preventDefault();
    audio.start();
    input[key] = true;
  };
  const off = (e: Event) => {
    e.preventDefault();
    input[key] = false;
  };
  el.addEventListener("pointerdown", on);
  el.addEventListener("pointerup", off);
  el.addEventListener("pointercancel", off);
  el.addEventListener("pointerleave", off);
}
bind("gasBtn", "gas");
bind("brakeBtn", "brake");
bind("leftBtn", "left");
bind("rightBtn", "right");
const keyMap: Record<string, "gas" | "brake" | "left" | "right"> = {
  ArrowUp: "gas",
  KeyW: "gas",
  ArrowDown: "brake",
  KeyS: "brake",
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
};
addEventListener("keydown", (e) => {
  const k = keyMap[e.code];
  if (k) {
    input[k] = true;
    audio.start();
    e.preventDefault();
  }
  if (e.code === "KeyH") audio.horn();
});
addEventListener("keyup", (e) => {
  const k = keyMap[e.code];
  if (k) input[k] = false;
});
let deferredInstall: Event | null = null;
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstall = e;
  ($("installBtn") as HTMLButtonElement).hidden = false;
});
$("installBtn").addEventListener("click", async () => {
  const p = deferredInstall as unknown as { prompt(): Promise<void> } | null;
  await p?.prompt();
});
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();
renderMenu();

/* ---------- Loop ---------- */
const camPos = new THREE.Vector3(-80, 90, -520),
  look = new THREE.Vector3();
let last = performance.now(),
  fpsFrames = 0,
  fpsTime = 0,
  fps = 60;
function crash(pushX: number, pushY: number) {
  if (crashCooldown > 0) return;
  crashCooldown = 0.9;
  damage++;
  audio.crash();
  playerCarState.speed *= -0.25;
  playerCarState.x += pushX;
  playerCarState.y += pushY;
  toast("خبطت! كمّل بهدوء");
}
function animate(now: number) {
  requestAnimationFrame(animate);
  const dt = clamp((now - last) / 1000, 0, 0.12);
  last = now;
  fpsFrames++;
  fpsTime += dt;
  if (fpsTime >= 0.5) {
    fps = Math.round(fpsFrames / fpsTime);
    fpsFrames = 0;
    fpsTime = 0;
  }
  if (playing) {
    timeLeft -= dt;
    crashCooldown = Math.max(0, crashCooldown - dt);
    if (timeLeft <= 0) {
      timeLeft = 0;
      toast("الوقت خلص، حاول تاني");
      startLevel(current);
    }
    const before = { ...playerCarState };
    const steps = Math.max(1, Math.ceil(dt / 0.033));
    for (let i = 0; i < steps; i++) stepCar(playerCarState, input, dt / steps);
    const inLot =
      Math.abs(playerCarState.x - BAY.x) < 280 && Math.abs(playerCarState.y - BAY.y) < 165;
    const offRoad =
      Math.abs(playerCarState.y - roadCenterY(playerCarState.x, level.curve)) > ROAD_HALF + 8 &&
      !inLot;
    if (offRoad) playerCarState.speed *= Math.pow(0.35, dt); // sand slows you, no harsh stop
    playerCarState.x = clamp(playerCarState.x, -120, WORLD_END - 60);
    for (const t of traffic) {
      const nowS = performance.now() / 1000;
      let target = t.baseSpeed;
      if (t.type === "tuktuk") {
        t.laneTarget = 58 + Math.sin(nowS * 0.9 + t.phase) * 26;
      } else if (t.type === "microbus") {
        const nearStop = [1150, 2150, 3150].some((sx) => Math.abs(t.x - sx) < 130);
        if (nearStop && t.stopUntil < nowS && seeded(Math.floor(t.x / 130) + t.phase * 10) > 0.35)
          t.stopUntil = nowS + 2.6;
        if (nowS < t.stopUntil) {
          target = 0;
          t.laneTarget = 70;
        } else t.laneTarget = 34;
      } else if (t.type === "taxi") {
        t.laneTarget = [-38, -4, 30][Math.floor(nowS / 7 + t.phase) % 3];
      } else if (t.type === "bus") {
        t.laneTarget = -8;
      } else if (t.type === "truck") {
        t.laneTarget = 62;
      }
      t.speed += clamp(target - t.speed, -95 * dt, 55 * dt);
      t.lane += clamp(t.laneTarget - t.lane, -26 * dt, 26 * dt);
      t.x += t.speed * dt;
      if (t.x > WORLD_END - 350) t.x = 500;
      const ty = roadCenterY(t.x, level.curve) + t.lane;
      const distP = Math.hypot(playerCarState.x - t.x, playerCarState.y - ty);
      if (distP < 260 && nowS > t.nextHonk) {
        audio.hornFor(t.type, clamp(1 - distP / 300, 0.15, 0.8));
        t.nextHonk = nowS + 6 + seeded(t.phase * 91 + nowS) * 12;
      }
      if (distP < VEHICLES[t.type].radius)
        crash((playerCarState.x - t.x) * 0.22, (playerCarState.y - ty) * 0.22);
    }
    for (const ped of pedestrians) {
      ped.y += ped.dir * 13 * dt;
      const homeY = roadCenterY(ped.x, level.curve) + ROAD_HALF - 18;
      if (ped.y < homeY - 34) ped.dir = 1;
      if (ped.y > homeY + 44) ped.dir = -1;
      ped.g.position.set(ped.x, Math.abs(Math.sin(performance.now() / 160 + ped.x)) * 0.7, -ped.y);
      if (
        Math.hypot(playerCarState.x - ped.x, playerCarState.y - ped.y) < 20 &&
        Math.abs(playerCarState.speed) > 25
      ) {
        satisfaction = Math.max(0, satisfaction - 25);
        playerCarState.speed = 0;
        toast("خلي بالك! مشاة عند السلم");
        crashCooldown = 1;
      }
    }
    const laneOffset = playerCarState.y - roadCenterY(playerCarState.x, level.curve);
    if (laneOffset < -ROAD_HALF + 38 && !inLot) {
      brtTimer += dt;
      if (brtTimer > 2.5) {
        brtTimer = 0;
        satisfaction = Math.max(0, satisfaction - 10);
        save.coins = Math.max(0, save.coins - 20);
        toast("دي حارة BRT! ممنوع");
      }
    } else brtTimer = Math.max(0, brtTimer - dt);
    for (const c of cones)
      if (Math.hypot(playerCarState.x - c.x, playerCarState.y - c.y) < 17)
        crash((playerCarState.x - c.x) * 0.3, (playerCarState.y - c.y) * 0.3);
    if (
      !inLot &&
      Math.abs(playerCarState.y - roadCenterY(playerCarState.x, level.curve)) > ROAD_HALF + 26 &&
      playerCarState.x < BAY.x - 330
    ) {
      playerCarState.y = before.y;
      crash(0, playerCarState.y > roadCenterY(playerCarState.x, level.curve) ? -8 : 8);
    }
    const stopX = [1150, 2150, 3150][stopIndex];
    if (stopIndex < 3) {
      const sy = roadCenterY(stopX, level.curve) + ROAD_HALF - 18;
      if (
        Math.abs(playerCarState.x - stopX) < 92 &&
        Math.abs(playerCarState.y - sy) < 30 &&
        Math.abs(playerCarState.speed) < 9
      ) {
        save.coins += 35;
        audio.coin();
        toast(`نزل راكب ${level.stops[stopIndex]}. شكرًا يا أسطى`);
        stopIndex++;
        parkTimer = 0;
        if (stopIndex < 3)
          setTimeout(() => toast(`على جنب يا أسطى… ${level.stops[stopIndex]}`), 1800);
      } else if (playerCarState.x > stopX + 210) {
        satisfaction = Math.max(0, satisfaction - 20);
        save.coins = Math.max(0, save.coins - 30);
        toast(`فاتتك نزلة ${level.stops[stopIndex]}! الراكب زعلان`);
        stopIndex++;
      }
    }
    const inBay =
      Math.abs(playerCarState.x - BAY.x) < level.bay * 0.34 &&
      Math.abs(playerCarState.y - (BAY.y + 72)) < 52;
    if (stopIndex >= 3 && inBay && Math.abs(playerCarState.speed) < 9) {
      parkTimer += dt;
      $("objective").textContent = "ثبّت العربية… قربت تخلص";
      if (parkTimer > 0.8) finish();
    } else {
      parkTimer = 0;
      const dist = Math.max(
        0,
        Math.round(Math.hypot(BAY.x - playerCarState.x, BAY.y + 72 - playerCarState.y) / 10),
      );
      $("objective").textContent =
        stopIndex < 3
          ? `على جنب يا أسطى… ${level.stops[stopIndex]} · رضا الركاب ${satisfaction}% · الوقت ${Math.ceil(timeLeft)}`
          : playerCarState.x < BAY.x - 330
            ? `آخر الخط بعد ${dist} متر · الوقت ${Math.ceil(timeLeft)}`
            : `ادخل الركنة الخضراء ووقّف · الوقت ${Math.ceil(timeLeft)}`;
    }
    audio.engine(playerCarState.speed, true);
    $("stats").textContent =
      `${Math.abs(Math.round(playerCarState.speed * 0.36))} كم/س · خبطات ${damage} · عملات ${save.coins}`;
  }
  for (const t of traffic) {
    const ty = roadCenterY(t.x, level.curve) + t.lane;
    t.g.position.set(t.x, 0, -ty);
    t.g.rotation.y = -Math.atan2(
      roadCenterY(t.x + 30, level.curve) - roadCenterY(t.x - 30, level.curve),
      60,
    );
    for (const w of t.g.userData.wheels as THREE.Group[]) w.rotation.z -= (t.speed * dt) / 3;
  }
  const wheelImg = document.getElementById("wheelImg");
  if (wheelImg) wheelImg.style.transform = `rotate(${playerCarState.steer * 115}deg)`;
  player.position.set(playerCarState.x, 0, -playerCarState.y);
  player.rotation.y = -playerCarState.angle;
  for (const w of player.userData.wheels as THREE.Group[])
    w.rotation.z -= (playerCarState.speed * dt) / 3;
  const ring = world.getObjectByName("ring");
  if (ring) {
    ring.rotation.z += dt * 1.4;
    ring.position.y = 2 + Math.sin(now / 280) * 0.8;
  }
  const back =
    camMode === 2 ? -18 : camMode === 1 ? 175 : 80 + Math.abs(playerCarState.speed) * 0.08;
  const desired = new THREE.Vector3(
    playerCarState.x - Math.cos(playerCarState.angle) * back,
    camMode === 2 ? 17 : camMode === 1 ? 150 : 42 + Math.abs(playerCarState.speed) * 0.03,
    -playerCarState.y + Math.sin(playerCarState.angle) * back,
  );
  camPos.lerp(desired, 1 - Math.pow(0.0018, dt));
  camera.position.copy(camPos);
  look.set(
    playerCarState.x + Math.cos(playerCarState.angle) * 72,
    4,
    -playerCarState.y - Math.sin(playerCarState.angle) * 72,
  );
  camera.lookAt(look);
  camera.fov = 58 + (Math.abs(playerCarState.speed) / 335) * 7;
  camera.updateProjectionMatrix();
  sun.position.set(playerCarState.x - 180, 320, -playerCarState.y + 140);
  sun.target.position.set(playerCarState.x, 0, -playerCarState.y);
  if ((fpsFrames & 7) === 0)
    world.children.forEach((o) => {
      const cx = o.userData.cullX as number;
      o.visible = !cx || Math.abs(cx - playerCarState.x) < 820;
    });
  renderer.render(scene, camera);
  (window as unknown as { __rakna: unknown }).__rakna = {
    playing,
    x: playerCarState.x,
    y: playerCarState.y,
    speed: playerCarState.speed,
    steer: playerCarState.steer,
    angle: playerCarState.angle,
    damage,
    fps,
    stopIndex,
    satisfaction,
    trafficTypes: traffic.map((t) => t.type),
    bay: { x: BAY.x, y: BAY.y + 72 },
    teleportToStop: () => {
      const sx = [1150, 2150, 3150][stopIndex];
      playerCarState.x = sx;
      playerCarState.y = roadCenterY(sx, level.curve) + ROAD_HALF - 18;
      playerCarState.speed = 0;
    },
    teleportToBay: () => {
      playerCarState.x = BAY.x;
      playerCarState.y = BAY.y + 72;
      playerCarState.speed = 0;
    },
  };
}
requestAnimationFrame(animate);
