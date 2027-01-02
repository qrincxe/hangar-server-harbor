import * as THREE from "three";
import { B, HALF, SPAWN, ATLAS_COLS, ATLAS_ROWS, casts, cell, generateIsland, glows, hash, inside, isOpaque, tileOf } from "./voxel-data";
import type { WorldKind } from "./voxel-data";
import { atlas } from "./voxel-icons";

/** One face of a cube: outward direction, its four corners and their texture corners. */
const FACES: readonly { dir: readonly [number, number, number]; corners: readonly (readonly [number, number, number, number, number])[] }[] = [
  { dir: [-1, 0, 0], corners: [[0, 1, 0, 0, 1], [0, 0, 0, 0, 0], [0, 1, 1, 1, 1], [0, 0, 1, 1, 0]] },
  { dir: [1, 0, 0], corners: [[1, 1, 1, 0, 1], [1, 0, 1, 0, 0], [1, 1, 0, 1, 1], [1, 0, 0, 1, 0]] },
  { dir: [0, -1, 0], corners: [[1, 0, 1, 1, 0], [0, 0, 1, 0, 0], [1, 0, 0, 1, 1], [0, 0, 0, 0, 1]] },
  { dir: [0, 1, 0], corners: [[0, 1, 1, 1, 1], [1, 1, 1, 0, 1], [0, 1, 0, 1, 0], [1, 1, 0, 0, 0]] },
  { dir: [0, 0, -1], corners: [[1, 0, 0, 0, 0], [0, 0, 0, 1, 0], [1, 1, 0, 0, 1], [0, 1, 0, 1, 1]] },
  { dir: [0, 0, 1], corners: [[0, 0, 1, 0, 0], [1, 0, 1, 1, 0], [0, 1, 1, 0, 1], [1, 1, 1, 1, 1]] },
];
const AO = [0.5, 0.68, 0.84, 1];
const PARTICLES = 420;
const GRAVITY = 22;
const FUSE = 1.7;
const BLAST = 3.1;
const SPIN = 0.07;
const WEATHER = 240;

type Pair = readonly [number, number];
/** How one world is lit and what drifts through its air. Pairs are [day, night]; a fixed `night` removes the switch. */
interface Theme {
  night: number | null;
  sky: Pair; ground: number; sun: Pair; sunPower: Pair; skyPower: Pair;
  cloud: Pair; cloudOpacity: Pair; stars: Pair; starTint: number;
  glow: Pair; glowTint: readonly [number, number, number];
  discs: "both" | "moon" | "none"; moonTint: number;
  land: Pair;
  weather: { colour: number; count: number; rise: number; drift: number; size: number; additive: boolean; night: boolean } | null;
}
const THEMES: Record<WorldKind, Theme> = {
  meadow: {
    night: null, sky: [0xdcebff, 0x6f84c4], ground: 0x8c7a5c, sun: [0xfff1d8, 0x9fb4ff], sunPower: [2.7, 0.55], skyPower: [1.7, 0.45],
    cloud: [0xffffff, 0x39435e], cloudOpacity: [0.78, 0.42], stars: [0, 1], starTint: 0xffffff, glow: [0.1, 1.6], glowTint: [1, 0.8, 0.55],
    discs: "both", moonTint: 0xffffff, land: [0x68a83a, 0x7e7e7e],
    weather: { colour: 0xd8ff7a, count: 46, rise: 0, drift: 0.7, size: 0.2, additive: true, night: true },
  },
  frost: {
    night: null, sky: [0xeaf3ff, 0x7f92cc], ground: 0xaab4c4, sun: [0xfff6ea, 0xa8bcff], sunPower: [2.3, 0.6], skyPower: [1.9, 0.5],
    cloud: [0xffffff, 0x3c4866], cloudOpacity: [0.85, 0.45], stars: [0, 1], starTint: 0xdcecff, glow: [0.1, 1.6], glowTint: [1, 0.8, 0.55],
    discs: "both", moonTint: 0xffffff, land: [0xeef4fa, 0x7e7e7e],
    weather: { colour: 0xffffff, count: 240, rise: -2.4, drift: 0.6, size: 0.17, additive: false, night: false },
  },
  ember: {
    night: 1, sky: [0xff8a5a, 0xff8a5a], ground: 0x40100c, sun: [0xffa468, 0xffa468], sunPower: [1.25, 1.25], skyPower: [0.8, 0.8],
    cloud: [0x2a1416, 0x2a1416], cloudOpacity: [0.55, 0.55], stars: [0, 0], starTint: 0xffffff, glow: [1.5, 1.5], glowTint: [1, 0.6, 0.3],
    discs: "none", moonTint: 0xffffff, land: [0x60282a, 0x2a1416],
    weather: { colour: 0xffa040, count: 150, rise: 1.7, drift: 0.8, size: 0.16, additive: true, night: false },
  },
  void: {
    night: 1, sky: [0xb9a4ff, 0xb9a4ff], ground: 0x241a40, sun: [0xddceff, 0xddceff], sunPower: [1.6, 1.6], skyPower: [0.95, 0.95],
    cloud: [0x5a3f9a, 0x5a3f9a], cloudOpacity: [0.16, 0.16], stars: [1, 1], starTint: 0xe2d4ff, glow: [1.6, 1.6], glowTint: [0.8, 0.55, 1],
    discs: "moon", moonTint: 0xc9a8ff, land: [0xccc6d8, 0x1c152c],
    weather: { colour: 0xc9a6ff, count: 90, rise: 0.25, drift: 0.35, size: 0.18, additive: true, night: false },
  },
};

type CritterKind = "pig" | "cat" | "dog";
interface Critter {
  kind: CritterKind; body: THREE.Group; tail: THREE.Object3D | null; home: readonly [number, number]; pace: number; hop: number;
  x: number; z: number; y: number; fromX: number; fromZ: number; toX: number; toZ: number; move: number; wait: number; vy: number; turn: number; facing: number; gone: boolean;
}

export interface WorldStats { mined: number; placed: number }
export interface WorldOptions { still: boolean; onStats: (stats: WorldStats) => void; onReady: () => void }
interface Hit { x: number; y: number; z: number; nx: number; ny: number; nz: number; t: number }
interface Fuse { x: number; y: number; z: number; t: number; mesh: THREE.Mesh }

function pixelTexture(rows: readonly string[], palette: Record<string, string>): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = rows.length;
  const g = c.getContext("2d");
  rows.forEach((row, y) => [...row].forEach((ch, x) => { const fill = palette[ch]; if (g && fill) { g.fillStyle = fill; g.fillRect(x, y, 1, 1); } }));
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class VoxelWorld {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 1, 400);
  private island = new THREE.Group();
  private world = generateIsland();
  private solid: THREE.Mesh;
  private clear: THREE.Mesh;
  private glowUniform = { value: 0.1 };
  private outline: THREE.LineSegments;
  private sun: THREE.DirectionalLight;
  private skyLight: THREE.HemisphereLight;
  private clouds: THREE.Object3D[] = [];
  /** Clouds turn with the camera, so they stay a backdrop and never drift in front of the island. */
  private sky = new THREE.Group();
  private cloudMaterial: THREE.MeshBasicMaterial;
  private stars: THREE.Points;
  private sunDisc: THREE.Mesh;
  private moonDisc: THREE.Mesh;
  private particles: THREE.InstancedMesh;
  private pPos = new Float32Array(PARTICLES * 3);
  private pVel = new Float32Array(PARTICLES * 3);
  private pLife = new Float32Array(PARTICLES);
  private pSize = new Float32Array(PARTICLES);
  private pNext = 0;
  private critters: Critter[] = [];
  private kind: WorldKind = "meadow";
  private theme: Theme = THEMES.meadow;
  private userNight = 0;
  private grow = 1;
  private glowTint = { value: new THREE.Vector3(1, 0.8, 0.55) };
  private bigStars: THREE.Points;
  private starOpacity = 0;
  private sunHalo: THREE.Mesh;
  private moonHalo: THREE.Mesh;
  private isletTop = new THREE.MeshLambertMaterial();
  private isletRock = new THREE.MeshLambertMaterial();
  private weather: THREE.Points;
  private wPos = new Float32Array(WEATHER * 3);
  private hover: { x: number; z: number } | null = null;
  private fuses: Fuse[] = [];
  private flash: THREE.Mesh;
  private flashLife = 0;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2(2, 2);
  private hovering = false;
  private drag: { id: number; x: number; y: number; moved: boolean; button: number } | null = null;
  private az = -0.62;
  private pol = 1.13;
  private azVel = 0;
  private dist = 50;
  private idle = 0;
  private shake = 0;
  private night = 0;
  private nightTarget = 0;
  private tool = 0;
  private lastBlock: number = B.PLANKS;
  private dirty = true;
  private stats: WorldStats = { mined: 0, placed: 0 };
  private frame = 0;
  private last = 0;
  private time = 0;
  private visible = true;
  private ready = false;
  private shift = 0;
  private fit = 0.9;
  private lift = 0;
  private observer: IntersectionObserver;
  private resizer: ResizeObserver;
  private dummy = new THREE.Object3D();
  private colour = new THREE.Color();
  private listeners: [EventTarget, string, EventListener][] = [];

  constructor(private canvas: HTMLCanvasElement, private options: WorldOptions) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const sheet = atlas();
    const map = new THREE.CanvasTexture(sheet.canvas);
    map.magFilter = THREE.NearestFilter;
    map.minFilter = THREE.NearestFilter;
    map.generateMipmaps = false;
    map.colorSpace = THREE.SRGBColorSpace;
    const blockMaterial = (transparent: boolean) => {
      const m = new THREE.MeshLambertMaterial({ map, vertexColors: true, transparent, depthWrite: !transparent });
      // Torchlight: each corner carries how much nearby glowstone or lava lights it, shown after dark.
      m.onBeforeCompile = (shader) => {
        shader.uniforms["uGlow"] = this.glowUniform;
        shader.uniforms["uGlowTint"] = this.glowTint;
        shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float glow;\nvarying float vGlow;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = glow;");
        shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uGlow;\nuniform vec3 uGlowTint;\nvarying float vGlow;").replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uGlowTint * vGlow * uGlow;");
      };
      return m;
    };
    this.solid = new THREE.Mesh(new THREE.BufferGeometry(), blockMaterial(false));
    this.solid.castShadow = this.solid.receiveShadow = true;
    this.clear = new THREE.Mesh(new THREE.BufferGeometry(), blockMaterial(true));
    this.clear.receiveShadow = true;
    this.clear.renderOrder = 2;
    this.solid.frustumCulled = this.clear.frustumCulled = false;
    this.island.add(this.solid, this.clear);
    this.scene.add(this.island);

    this.outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.01, 1.01, 1.01)), new THREE.LineBasicMaterial({ color: 0x0a0a0a }));
    this.outline.visible = false;
    this.island.add(this.outline);

    this.skyLight = new THREE.HemisphereLight(0xdcebff, 0x8c7a5c, 1.7);
    this.sun = new THREE.DirectionalLight(0xfff1d8, 2.7);
    this.sun.position.set(-17, 30, 20);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -20; sc.right = sc.top = 20; sc.near = 1; sc.far = 90;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.skyLight, this.sun, this.sun.target);

    this.cloudMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72 });
    this.scene.add(this.sky);
    for (let i = 0; i < 12; i++) {
      const w = 7 + hash(i, 1, 62) * 8, d = 4 + hash(i, 2, 62) * 3;
      const cloud = new THREE.Group();
      cloud.position.set(-56 + hash(i, 3, 62) * 112, hash(i, 4, 62) > 0.3 ? 8 + hash(i, 5, 62) * 14 : -13 - hash(i, 5, 62) * 8, -32 - hash(i, 6, 62) * 28);
      const slab = (sw: number, sh: number, sd: number, x: number, y: number, z: number) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, sd), this.cloudMaterial);
        m.position.set(x, y, z);
        cloud.add(m);
      };
      slab(w, 1.2, d, 0, 0, 0);
      slab(w * 0.58, 1.2, d * 0.7, w * (hash(i, 7, 62) - 0.5) * 0.3, 1.2, 0);
      slab(w * 0.3, 1, d * 0.5, w * (hash(i, 8, 62) - 0.5) * 0.5, 2.3, 0);
      this.clouds.push(cloud);
      this.sky.add(cloud);
    }
    // Far-off islets, so the island is not alone in the sky.
    for (const [x, y, z, k] of [[34, 17, -78, 1], [-6, -15, -70, 0.8], [58, 2, -92, 0.7]] as const) {
      const islet = new THREE.Group();
      islet.position.set(x, y, z);
      const piece = (w: number, h: number, py: number, material: THREE.Material) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w * k, h * k, w * k), material);
        m.position.y = py * k;
        islet.add(m);
      };
      piece(7, 1, 0, this.isletTop); piece(5, 1.8, -1.4, this.isletRock); piece(2.6, 2, -3.3, this.isletRock);
      this.sky.add(islet);
    }

    const starSpots = new Float32Array(900);
    for (let i = 0; i < 300; i++) {
      const v = new THREE.Vector3().setFromSphericalCoords(170, Math.acos(1 - 2 * hash(i, 7, 60)), hash(i, 13, 61) * Math.PI * 2);
      starSpots.set([v.x, v.y, v.z], i * 3);
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute("position", new THREE.BufferAttribute(starSpots, 3));
    this.stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({ color: 0xffffff, size: 1.8, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false }));
    // A few brighter stars that twinkle.
    const bigSpots = new Float32Array(180);
    for (let i = 0; i < 60; i++) {
      const v = new THREE.Vector3().setFromSphericalCoords(168, Math.acos(1 - 2 * hash(i, 17, 63)), hash(i, 19, 64) * Math.PI * 2);
      bigSpots.set([v.x, v.y, v.z], i * 3);
    }
    const bigGeometry = new THREE.BufferGeometry();
    bigGeometry.setAttribute("position", new THREE.BufferAttribute(bigSpots, 3));
    this.bigStars = new THREE.Points(bigGeometry, new THREE.PointsMaterial({ color: 0xffffff, size: 3.6, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false }));
    this.scene.add(this.stars, this.bigStars);

    const glowCanvas = document.createElement("canvas");
    glowCanvas.width = glowCanvas.height = 128;
    const gg = glowCanvas.getContext("2d");
    if (gg) {
      const fade = gg.createRadialGradient(64, 64, 4, 64, 64, 64);
      fade.addColorStop(0, "rgba(255,255,255,0.75)"); fade.addColorStop(0.35, "rgba(255,255,255,0.22)"); fade.addColorStop(1, "rgba(255,255,255,0)");
      gg.fillStyle = fade;
      gg.fillRect(0, 0, 128, 128);
    }
    const glowTexture = new THREE.CanvasTexture(glowCanvas);
    const halo = (size: number, colour: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: glowTexture, color: colour, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.position.set(63, 40.6, -98);
      m.lookAt(0, 0, 0);
      this.scene.add(m);
      return m;
    };
    this.sunHalo = halo(70, 0xffdf9a);
    this.moonHalo = halo(44, 0xa9c0ff);

    const disc = (texture: THREE.Texture) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(15, 15), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }));
      m.position.set(62, 40, -96);
      m.lookAt(0, 0, 0);
      this.scene.add(m);
      return m;
    };
    this.sunDisc = disc(pixelTexture(["........", ".oooooo.", ".oyyyyo.", ".oywwyo.", ".oywwyo.", ".oyyyyo.", ".oooooo.", "........"], { o: "#f6c445", y: "#ffe27a", w: "#fff7cf" }));
    this.moonDisc = disc(pixelTexture(["........", ".mmmmmm.", ".mmdmmm.", ".mmmmdm.", ".mdmmmm.", ".mmmdmm.", ".mmmmmm.", "........"], { m: "#e6ebf5", d: "#b3bdd1" }));

    this.particles = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), PARTICLES);
    this.particles.frustumCulled = false;
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < PARTICLES; i++) { this.particles.setMatrixAt(i, this.dummy.matrix); this.particles.setColorAt(i, this.colour.setRGB(1, 1, 1)); }
    this.island.add(this.particles);

    this.flash = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfff4d0, transparent: true, opacity: 0, depthWrite: false }));
    this.flash.visible = false;
    this.island.add(this.flash);

    this.weather = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size: 0.2, transparent: true, opacity: 0, depthWrite: false }));
    for (let i = 0; i < WEATHER; i++) this.wPos.set([(hash(i, 1, 65) - 0.5) * 38, -15 + hash(i, 2, 65) * 32, (hash(i, 3, 65) - 0.5) * 38], i * 3);
    this.weather.geometry.setAttribute("position", new THREE.BufferAttribute(this.wPos, 3));
    this.weather.frustumCulled = false;
    this.scene.add(this.weather);

    this.buildCritters();
    this.applyTheme();
    this.applyNight();
    this.rebuild();

    this.listen(canvas, "pointerdown", (e) => this.onDown(e as PointerEvent));
    this.listen(canvas, "pointermove", (e) => this.onMove(e as PointerEvent));
    this.listen(canvas, "pointerup", (e) => this.onUp(e as PointerEvent));
    this.listen(canvas, "pointercancel", () => { this.drag = null; });
    this.listen(canvas, "pointerleave", () => { this.hovering = false; });
    this.listen(canvas, "contextmenu", (e) => e.preventDefault());
    this.listen(document, "visibilitychange", () => this.wake());

    this.observer = new IntersectionObserver(([entry]) => { this.visible = entry?.isIntersecting ?? true; this.wake(); });
    this.observer.observe(canvas);
    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(canvas.parentElement ?? canvas);
    this.resize();
    this.wake();
  }

  setTool(tool: number) { this.tool = tool; if (tool) this.lastBlock = tool; }
  setNight(night: boolean) { this.userNight = night ? 1 : 0; this.aimNight(); }
  /** Swap the island for another world; the new one pops up out of nothing. */
  setWorld(kind: WorldKind) {
    if (kind === this.kind) return;
    this.kind = kind;
    this.theme = THEMES[kind];
    this.reset();
    this.applyTheme();
    this.aimNight();
    if (!this.options.still) { this.grow = 0; this.island.scale.setScalar(0.01); }
  }
  private aimNight() {
    this.nightTarget = this.theme.night ?? this.userNight;
    if (this.options.still || this.theme.night !== null) this.night = this.nightTarget;
    this.applyNight();
  }
  /** shift: how far right of centre the island sits; fit: share of the width it may fill; lift: how far above centre. */
  setFraming(shift: number, fit: number, lift: number) { this.shift = shift; this.fit = fit; this.lift = lift; this.resize(); }
  reset() {
    this.world = generateIsland(this.kind);
    for (const f of this.fuses) this.island.remove(f.mesh);
    this.fuses = [];
    this.stats = { mined: 0, placed: 0 };
    this.options.onStats({ ...this.stats });
    for (const c of this.critters) this.settle(c);
    this.dirty = true;
  }
  dispose() {
    cancelAnimationFrame(this.frame);
    this.frame = -1;
    this.observer.disconnect();
    this.resizer.disconnect();
    for (const [target, type, fn] of this.listeners) target.removeEventListener(type, fn);
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const m of materials) { (m as THREE.MeshBasicMaterial).map?.dispose(); m.dispose(); }
    });
    this.renderer.dispose();
  }

  private listen(target: EventTarget, type: string, fn: EventListener) { target.addEventListener(type, fn); this.listeners.push([target, type, fn]); }
  private get(x: number, y: number, z: number) { return inside(x, y, z) ? this.world[cell(x, y, z)] ?? 0 : 0; }
  private set(x: number, y: number, z: number, id: number) { if (inside(x, y, z)) { this.world[cell(x, y, z)] = id; this.dirty = true; } }

  private wake() {
    if (this.frame === -1) return;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (!this.visible || document.hidden) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private resize() {
    const box = (this.canvas.parentElement ?? this.canvas).getBoundingClientRect();
    const w = Math.max(1, Math.round(box.width)), h = Math.max(1, Math.round(box.height));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.setViewOffset(w, h, -this.shift * w, this.lift * h, w, h);
    const slope = Math.tan((this.camera.fov * Math.PI) / 360);
    this.dist = Math.max(15 / (slope * 0.82), 12.5 / (slope * this.camera.aspect * this.fit));
    this.camera.updateProjectionMatrix();
    if (this.ready) this.render();
  }

  private rebuild() {
    this.dirty = false;
    const lights: number[] = [];
    for (let y = -HALF; y < HALF; y++) for (let z = -HALF; z < HALF; z++) for (let x = -HALF; x < HALF; x++) {
      if (!casts(this.get(x, y, z)) || lights.length >= 240) continue;
      // Only lights with an open side reach anything.
      if (FACES.some(({ dir }) => !isOpaque(this.get(x + dir[0], y + dir[1], z + dir[2])))) lights.push(x + 0.5, y + 0.5, z + 0.5);
    }
    const buffers = [0, 1].map(() => ({ position: [] as number[], normal: [] as number[], uv: [] as number[], color: [] as number[], glow: [] as number[], index: [] as number[] }));
    const ao: number[] = [0, 0, 0, 0];
    for (let y = -HALF; y < HALF; y++) for (let z = -HALF; z < HALF; z++) for (let x = -HALF; x < HALF; x++) {
      const id = this.world[cell(x, y, z)] ?? 0;
      if (!id) continue;
      const see = !isOpaque(id);
      const out = buffers[see ? 1 : 0];
      if (!out) continue;
      const low = id === B.WATER && this.get(x, y + 1, z) !== B.WATER;
      FACES.forEach((face) => {
        const [dx, dy, dz] = face.dir;
        const next = this.get(x + dx, y + dy, z + dz);
        if (isOpaque(next) || (see && next === id)) return;
        const tile = tileOf(id, dy > 0 ? 0 : dy < 0 ? 2 : 1);
        const tu = tile % ATLAS_COLS, tv = Math.floor(tile / ATLAS_COLS);
        const start = out.position.length / 3;
        face.corners.forEach((c, i) => {
          const px = x + c[0], py = y + (low && c[1] ? 0.86 : c[1]), pz = z + c[2];
          out.position.push(px, py, pz);
          out.normal.push(dx, dy, dz);
          out.uv.push((tu + 0.01 + c[3] * 0.98) / ATLAS_COLS, 1 - (tv + 0.99 - c[4] * 0.98) / ATLAS_ROWS);
          // Corner shading: the two neighbours along the face and the one diagonal to them.
          const sx = c[0] ? 1 : -1, sy = c[1] ? 1 : -1, sz = c[2] ? 1 : -1;
          let a = 0, b = 0, d = 0;
          if (dx) { a = +isOpaque(this.get(x + dx, y + sy, z)); b = +isOpaque(this.get(x + dx, y, z + sz)); d = +isOpaque(this.get(x + dx, y + sy, z + sz)); }
          else if (dy) { a = +isOpaque(this.get(x + sx, y + dy, z)); b = +isOpaque(this.get(x, y + dy, z + sz)); d = +isOpaque(this.get(x + sx, y + dy, z + sz)); }
          else { a = +isOpaque(this.get(x + sx, y, z + dz)); b = +isOpaque(this.get(x, y + sy, z + dz)); d = +isOpaque(this.get(x + sx, y + sy, z + dz)); }
          const level = see ? 3 : a && b ? 0 : 3 - a - b - d;
          ao[i] = level;
          const shade = AO[level] ?? 1;
          out.color.push(shade, shade, shade);
          let glow = glows(id) ? 1.5 : 0;
          if (!glow) for (let l = 0; l < lights.length; l += 3) {
            const reach = 1 - Math.hypot(px + dx * 0.4 - (lights[l] ?? 0), py + dy * 0.4 - (lights[l + 1] ?? 0), pz + dz * 0.4 - (lights[l + 2] ?? 0)) / 9;
            if (reach > 0) glow += reach * reach;
          }
          out.glow.push(Math.min(glow, 1.5));
        });
        if ((ao[0] ?? 0) + (ao[3] ?? 0) > (ao[1] ?? 0) + (ao[2] ?? 0)) out.index.push(start, start + 1, start + 3, start, start + 3, start + 2);
        else out.index.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
      });
    }
    [this.solid, this.clear].forEach((mesh, i) => {
      const b = buffers[i];
      if (!b) return;
      mesh.geometry.dispose();
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(b.position, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(b.normal, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(b.uv, 2));
      g.setAttribute("color", new THREE.Float32BufferAttribute(b.color, 3));
      g.setAttribute("glow", new THREE.Float32BufferAttribute(b.glow, 1));
      g.setIndex(b.index);
      mesh.geometry = g;
    });
  }

  private applyNight() {
    const n = this.night, t = this.theme;
    const mix = (pair: Pair) => pair[0] + (pair[1] - pair[0]) * n;
    const blend = (target: THREE.Color, pair: Pair) => target.set(pair[0]).lerp(this.colour.set(pair[1]), n);
    this.skyLight.intensity = mix(t.skyPower);
    blend(this.skyLight.color, t.sky);
    this.skyLight.groundColor.set(t.ground);
    this.sun.intensity = mix(t.sunPower);
    blend(this.sun.color, t.sun);
    this.glowUniform.value = mix(t.glow);
    blend(this.cloudMaterial.color, t.cloud);
    this.cloudMaterial.opacity = mix(t.cloudOpacity);
    this.starOpacity = mix(t.stars);
    (this.stars.material as THREE.PointsMaterial).opacity = this.starOpacity;
    (this.bigStars.material as THREE.PointsMaterial).opacity = this.starOpacity;
    const sun = t.discs === "both" ? 1 - n : 0, moon = t.discs === "none" ? 0 : n;
    (this.sunDisc.material as THREE.MeshBasicMaterial).opacity = sun;
    (this.sunHalo.material as THREE.MeshBasicMaterial).opacity = sun * 0.9;
    (this.moonDisc.material as THREE.MeshBasicMaterial).opacity = moon;
    (this.moonHalo.material as THREE.MeshBasicMaterial).opacity = moon * 0.55;
    if (t.weather) (this.weather.material as THREE.PointsMaterial).opacity = t.weather.night ? n * 0.95 : 0.9;
  }
  /** Everything about a world that does not change with the time of day. */
  private applyTheme() {
    const t = this.theme;
    this.glowTint.value.set(...t.glowTint);
    (this.stars.material as THREE.PointsMaterial).color.set(t.starTint);
    (this.bigStars.material as THREE.PointsMaterial).color.set(t.starTint);
    (this.moonDisc.material as THREE.MeshBasicMaterial).color.set(t.moonTint);
    (this.moonHalo.material as THREE.MeshBasicMaterial).color.set(t.discs === "moon" ? t.moonTint : 0xa9c0ff);
    this.isletTop.color.set(t.land[0]);
    this.isletRock.color.set(t.land[1]);
    const material = this.weather.material as THREE.PointsMaterial;
    this.weather.visible = t.weather !== null;
    if (t.weather) {
      material.color.set(t.weather.colour);
      material.size = t.weather.size;
      material.blending = t.weather.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
      material.needsUpdate = true;
      this.weather.geometry.setDrawRange(0, t.weather.count);
    }
  }
  private stepWeather(dt: number) {
    const w = this.theme.weather;
    if (!w || (w.night && this.night < 0.05)) return;
    for (let i = 0; i < w.count; i++) {
      const o = i * 3;
      this.wPos[o] = (this.wPos[o] ?? 0) + Math.sin(this.time * 0.8 + i) * w.drift * dt;
      this.wPos[o + 2] = (this.wPos[o + 2] ?? 0) + Math.cos(this.time * 0.6 + i * 1.7) * w.drift * dt;
      let y = (this.wPos[o + 1] ?? 0) + (w.rise + Math.sin(this.time * 1.3 + i * 2.1) * w.drift * 0.4) * dt;
      if (y > 17) y -= 32; else if (y < -15) y += 32;
      this.wPos[o + 1] = y;
    }
    const attribute = this.weather.geometry.getAttribute("position");
    attribute.needsUpdate = true;
  }

  private part(group: THREE.Object3D, w: number, h: number, d: number, colour: number, x: number, y: number, z: number) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color: colour }));
    m.position.set(x, y, z);
    m.castShadow = true;
    group.add(m);
  }
  /** The island's animals: the crowned pig, a slate-grey cat and a tan dog. All face +z. */
  private buildCritters() {
    const make = (kind: CritterKind, home: readonly [number, number], pace: number, hop: number, build: (g: THREE.Group) => THREE.Object3D | null) => {
      const body = new THREE.Group();
      const tail = build(body);
      this.island.add(body);
      this.critters.push({ kind, body, tail, home, pace, hop, x: 0, z: 0, y: 0, fromX: 0, fromZ: 0, toX: 0, toZ: 0, move: 1, wait: 0.5 + Math.random() * 2, vy: 0, turn: 0, facing: 0, gone: false });
    };
    const legs = (g: THREE.Group, w: number, h: number, colour: number, dx: number, dz: number) => {
      for (const [x, z] of [[-dx, -dz], [dx, -dz], [-dx, dz], [dx, dz]] as const) this.part(g, w, h, w, colour, x, h / 2, z);
    };
    make("pig", SPAWN, 1.6, 4.2, (g) => {
      this.part(g, 0.56, 0.44, 0.86, 0xeea0a6, 0, 0.5, 0);
      this.part(g, 0.5, 0.46, 0.46, 0xf2aab0, 0, 0.66, 0.58);
      this.part(g, 0.26, 0.18, 0.08, 0xd98890, 0, 0.58, 0.84);
      this.part(g, 0.07, 0.07, 0.02, 0x222222, -0.15, 0.74, 0.815);
      this.part(g, 0.07, 0.07, 0.02, 0x222222, 0.15, 0.74, 0.815);
      legs(g, 0.18, 0.3, 0xe2929a, 0.18, 0.28);
      this.part(g, 0.4, 0.08, 0.4, 0xf3c744, 0, 0.93, 0.58);
      for (const [x, z] of [[-0.16, 0.42], [0.16, 0.42], [-0.16, 0.74], [0.16, 0.74], [0, 0.42]] as const) this.part(g, 0.08, 0.1, 0.08, 0xf3c744, x, 1.01, z);
      this.part(g, 0.08, 0.06, 0.02, 0xd8453a, 0, 0.93, 0.79);
      return null;
    });
    make("cat", [2, 7], 2.4, 3.6, (g) => {
      const coat = 0x6c7a92, cream = 0xf1e6cf;
      this.part(g, 0.3, 0.28, 0.7, coat, 0, 0.38, 0);
      this.part(g, 0.24, 0.06, 0.5, cream, 0, 0.235, 0);
      this.part(g, 0.34, 0.3, 0.3, coat, 0, 0.52, 0.46);
      this.part(g, 0.09, 0.1, 0.07, coat, -0.115, 0.71, 0.46);
      this.part(g, 0.09, 0.1, 0.07, coat, 0.115, 0.71, 0.46);
      this.part(g, 0.16, 0.1, 0.05, cream, 0, 0.45, 0.63);
      this.part(g, 0.05, 0.04, 0.02, 0xe58a96, 0, 0.5, 0.66);
      this.part(g, 0.06, 0.06, 0.02, 0x7bdc5a, -0.09, 0.57, 0.615);
      this.part(g, 0.06, 0.06, 0.02, 0x7bdc5a, 0.09, 0.57, 0.615);
      legs(g, 0.09, 0.26, cream, 0.09, 0.25);
      const tail = new THREE.Group();
      tail.position.set(0, 0.46, -0.34);
      this.part(tail, 0.07, 0.42, 0.07, coat, 0, 0.2, 0);
      this.part(tail, 0.075, 0.1, 0.075, cream, 0, 0.44, 0);
      g.add(tail);
      return tail;
    });
    make("dog", [-3, -2], 2, 4, (g) => {
      const coat = 0xb9834f, light = 0xe2bd8a, dark = 0x5d3d24;
      this.part(g, 0.4, 0.38, 0.78, coat, 0, 0.5, 0);
      this.part(g, 0.43, 0.41, 0.07, 0x3f8fd6, 0, 0.5, 0.31);
      this.part(g, 0.4, 0.38, 0.36, coat, 0, 0.7, 0.52);
      this.part(g, 0.2, 0.16, 0.18, light, 0, 0.62, 0.77);
      this.part(g, 0.08, 0.06, 0.03, 0x1e1a18, 0, 0.68, 0.87);
      this.part(g, 0.08, 0.22, 0.16, dark, -0.23, 0.74, 0.48);
      this.part(g, 0.08, 0.22, 0.16, dark, 0.23, 0.74, 0.48);
      this.part(g, 0.06, 0.06, 0.02, 0x1e1a18, -0.11, 0.78, 0.705);
      this.part(g, 0.06, 0.06, 0.02, 0x1e1a18, 0.11, 0.78, 0.705);
      legs(g, 0.12, 0.32, coat, 0.13, 0.28);
      const tail = new THREE.Group();
      tail.position.set(0, 0.62, -0.38);
      this.part(tail, 0.09, 0.09, 0.32, coat, 0, 0.06, -0.14);
      this.part(tail, 0.095, 0.095, 0.1, light, 0, 0.1, -0.3);
      g.add(tail);
      return tail;
    });
    for (const c of this.critters) this.settle(c);
  }
  /** Height a walker stands at in this column, or null when there is no ground. */
  private ground(x: number, z: number, from = HALF - 2): number | null {
    for (let y = Math.min(from, HALF - 2); y >= -HALF; y--) if (isOpaque(this.get(x, y, z)) && !this.get(x, y + 1, z)) return y + 1;
    return null;
  }
  /** Like ground, but never on lava. */
  private footing(x: number, z: number, from?: number): number | null {
    const y = this.ground(x, z, from);
    return y !== null && this.get(x, y - 1, z) !== B.LAVA ? y : null;
  }
  /** Put an animal back at its home, or the nearest low ground to it. */
  private settle(c: Critter) {
    let spot: readonly [number, number] | null = null;
    for (let r = 0; r <= 8 && !spot; r++) for (let dx = -r; dx <= r && !spot; dx++) for (let dz = -r; dz <= r && !spot; dz++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      const y = this.footing(c.home[0] + dx, c.home[1] + dz);
      if (y !== null && y <= 4) spot = [c.home[0] + dx, c.home[1] + dz];
    }
    c.gone = spot === null;
    c.body.visible = !c.gone;
    if (!spot) return;
    c.x = spot[0] + 0.5; c.z = spot[1] + 0.5; c.move = 1; c.vy = 0; c.turn = 0;
    c.y = this.footing(spot[0], spot[1]) ?? 2;
    c.body.position.set(c.x, c.y, c.z);
  }
  private stepCritter(c: Critter, dt: number) {
    if (c.gone) return;
    const cx = Math.floor(c.x), cz = Math.floor(c.z);
    if (c.move < 1) {
      c.move = Math.min(1, c.move + dt * c.pace);
      c.x = c.fromX + (c.toX - c.fromX) * c.move;
      c.z = c.fromZ + (c.toZ - c.fromZ) * c.move;
    } else if (!this.options.still && (c.wait -= dt) < 0) {
      // The dog trots after whatever block the pointer is on.
      const chase = c.kind === "dog" ? this.hover : null;
      c.wait = chase ? 0.15 + Math.random() * 0.3 : 0.8 + Math.random() * 2.6;
      const here = this.footing(cx, cz, Math.ceil(c.y) + 1);
      const taken = (x: number, z: number) => this.critters.some((o) => o !== c && !o.gone && Math.floor(o.move < 1 ? o.toX : o.x) === x && Math.floor(o.move < 1 ? o.toZ : o.z) === z);
      const steps = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).filter(([dx, dz]) => {
        const there = this.footing(cx + dx, cz + dz, Math.ceil(c.y) + 2);
        return here !== null && there !== null && Math.abs(there - here) <= 1 && !this.get(cx + dx, there + 1, cz + dz) && !taken(cx + dx, cz + dz);
      });
      let step = steps[Math.floor(Math.random() * steps.length)];
      if (chase && Math.hypot(chase.x - c.x, chase.z - c.z) < 1.6) step = undefined;
      else if (chase && Math.random() < 0.85) step = [...steps].sort((a, b) => Math.hypot(chase.x - c.x - a[0], chase.z - c.z - a[1]) - Math.hypot(chase.x - c.x - b[0], chase.z - c.z - b[1]))[0];
      if (step) {
        c.fromX = c.x; c.fromZ = c.z; c.toX = cx + step[0] + 0.5; c.toZ = cz + step[1] + 0.5; c.move = 0;
        c.facing = Math.atan2(step[0], step[1]);
        c.vy = c.hop;
      }
    }
    const floor = this.ground(Math.floor(c.x), Math.floor(c.z), Math.ceil(c.y) + 1);
    c.vy -= GRAVITY * dt;
    c.y += c.vy * dt;
    if (floor !== null && c.y <= floor) { c.y = floor; c.vy = 0; }
    if (c.y < -HALF - 6) {
      // Fell off the world: come back home if any ground is left there.
      this.settle(c);
      if (c.gone) return;
      c.y += 6;
    }
    if (c.turn > 0) c.turn = Math.max(0, c.turn - dt * 9);
    c.body.position.set(c.x, c.y, c.z);
    let delta = c.facing + c.turn - c.body.rotation.y;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    c.body.rotation.y += c.turn > 0 ? delta : delta * Math.min(1, dt * 10);
    if (c.tail && !this.options.still) {
      if (c.kind === "dog") c.tail.rotation.set(0.5, Math.sin(this.time * 13) * 0.55, 0);
      else c.tail.rotation.set(-0.55 + Math.sin(this.time * 1.9) * 0.22, 0, Math.sin(this.time * 1.3) * 0.12);
    }
  }

  private burst(x: number, y: number, z: number, rgb: readonly [number, number, number], count: number, speed: number, spread = 0.5) {
    for (let i = 0; i < count; i++) {
      const n = this.pNext = (this.pNext + 1) % PARTICLES;
      this.pPos.set([x + (Math.random() - 0.5) * spread * 2, y + (Math.random() - 0.5) * spread * 2, z + (Math.random() - 0.5) * spread * 2], n * 3);
      this.pVel.set([(Math.random() - 0.5) * speed, Math.random() * speed * 0.9 + 1, (Math.random() - 0.5) * speed], n * 3);
      this.pLife[n] = 0.5 + Math.random() * 0.6;
      this.pSize[n] = 0.1 + Math.random() * 0.12;
      const k = 0.75 + Math.random() * 0.35;
      this.particles.setColorAt(n, this.colour.setRGB(rgb[0] * k, rgb[1] * k, rgb[2] * k, THREE.SRGBColorSpace));
    }
    if (this.particles.instanceColor) this.particles.instanceColor.needsUpdate = true;
  }
  private stepParticles(dt: number) {
    for (let i = 0; i < PARTICLES; i++) {
      const life = this.pLife[i] ?? 0;
      if (life <= 0) continue;
      const left = life - dt;
      this.pLife[i] = left;
      const o = i * 3;
      this.pVel[o + 1] = (this.pVel[o + 1] ?? 0) - GRAVITY * 0.7 * dt;
      for (let a = 0; a < 3; a++) this.pPos[o + a] = (this.pPos[o + a] ?? 0) + (this.pVel[o + a] ?? 0) * dt;
      this.dummy.position.set(this.pPos[o] ?? 0, this.pPos[o + 1] ?? 0, this.pPos[o + 2] ?? 0);
      this.dummy.scale.setScalar(left > 0 ? (this.pSize[i] ?? 0.1) * Math.min(1, left * 4) : 0);
      this.dummy.updateMatrix();
      this.particles.setMatrixAt(i, this.dummy.matrix);
    }
    this.particles.instanceMatrix.needsUpdate = true;
  }

  private light(x: number, y: number, z: number, t: number) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.04, 1.04, 1.04), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
    mesh.position.set(x + 0.5, y + 0.5, z + 0.5);
    this.island.add(mesh);
    this.fuses.push({ x, y, z, t, mesh });
  }
  private explode(f: Fuse) {
    const sheet = atlas();
    this.island.remove(f.mesh);
    f.mesh.geometry.dispose();
    if (this.get(f.x, f.y, f.z) !== B.TNT) return;
    this.set(f.x, f.y, f.z, B.AIR);
    const r = Math.ceil(BLAST);
    let removed = 0;
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
      if (Math.hypot(dx, dy, dz) > BLAST + (Math.random() - 0.5) * 0.9) continue;
      const x = f.x + dx, y = f.y + dy, z = f.z + dz, id = this.get(x, y, z);
      if (!id) continue;
      if (id === B.TNT) { if (!this.fuses.some((o) => o !== f && o.x === x && o.y === y && o.z === z)) this.light(x, y, z, 0.25 + Math.random() * 0.35); continue; }
      this.set(x, y, z, B.AIR);
      if (id !== B.WATER) removed++;
      if (removed % 3 === 0) this.burst(x + 0.5, y + 0.5, z + 0.5, sheet.colour(id), 2, 13, 0.3);
    }
    this.burst(f.x + 0.5, f.y + 0.5, f.z + 0.5, [1, 0.85, 0.5], 26, 15, 0.8);
    this.flash.position.set(f.x + 0.5, f.y + 0.5, f.z + 0.5);
    this.flash.visible = true;
    this.flashLife = 1;
    this.shake = this.options.still ? 0 : 0.7;
    this.stats.mined += removed;
    this.options.onStats({ ...this.stats });
  }

  private ndc(e: PointerEvent) {
    const box = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - box.left) / box.width) * 2 - 1, -((e.clientY - box.top) / box.height) * 2 + 1);
  }
  /** First block under the pointer, walking the ray through the grid one cell at a time. */
  private pick(): Hit | null {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const o = this.raycaster.ray.origin.clone().sub(this.island.position), d = this.raycaster.ray.direction;
    let x = Math.floor(o.x), y = Math.floor(o.y), z = Math.floor(o.z);
    const sx = d.x > 0 ? 1 : -1, sy = d.y > 0 ? 1 : -1, sz = d.z > 0 ? 1 : -1;
    const tdx = Math.abs(1 / d.x), tdy = Math.abs(1 / d.y), tdz = Math.abs(1 / d.z);
    let tx = ((sx > 0 ? x + 1 - o.x : o.x - x) || 1e-9) * tdx, ty = ((sy > 0 ? y + 1 - o.y : o.y - y) || 1e-9) * tdy, tz = ((sz > 0 ? z + 1 - o.z : o.z - z) || 1e-9) * tdz;
    let nx = 0, ny = 0, nz = 0, t = 0;
    for (let i = 0; i < 500; i++) {
      const id = this.get(x, y, z);
      if (id && id !== B.WATER) return { x, y, z, nx, ny, nz, t };
      if (tx < ty && tx < tz) { t = tx; x += sx; tx += tdx; nx = -sx; ny = nz = 0; }
      else if (ty < tz) { t = ty; y += sy; ty += tdy; ny = -sy; nx = nz = 0; }
      else { t = tz; z += sz; tz += tdz; nz = -sz; nx = ny = 0; }
    }
    return null;
  }
  private act(place: boolean) {
    const hit = this.pick();
    const touched = this.raycaster.intersectObjects(this.critters.filter((c) => c.body.visible).map((c) => c.body), true)[0];
    if (touched && (!hit || touched.distance < hit.t)) {
      const pet = this.critters.find((c) => { for (let o: THREE.Object3D | null = touched.object; o; o = o.parent) if (o === c.body) return true; return false; });
      if (pet) {
        // Pet them: the pig and cat jump, the dog chases its tail.
        pet.vy = pet.kind === "dog" ? 4 : 7;
        pet.turn = Math.PI * (pet.kind === "dog" ? 4 : 2);
        this.burst(pet.x, pet.y + 1.2, pet.z, [0.95, 0.2, 0.25], 7, 3, 0.35);
      }
      return;
    }
    if (!hit) return;
    const sheet = atlas();
    if (!place) {
      const id = this.get(hit.x, hit.y, hit.z);
      this.set(hit.x, hit.y, hit.z, B.AIR);
      this.burst(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, sheet.colour(id), 12, 5);
      this.stats.mined++;
    } else {
      const x = hit.x + hit.nx, y = hit.y + hit.ny, z = hit.z + hit.nz, id = this.tool || this.lastBlock;
      const into = this.get(x, y, z);
      if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 3 || y > HALF - 4 || y < -HALF + 2 || (into && into !== B.WATER)) return;
      this.set(x, y, z, id);
      this.burst(x + 0.5, y + 0.5, z + 0.5, sheet.colour(id), 5, 3);
      if (id === B.TNT) this.light(x, y, z, FUSE);
      this.stats.placed++;
    }
    this.options.onStats({ ...this.stats });
  }

  private onDown(e: PointerEvent) {
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, button: e.button };
    this.canvas.setPointerCapture(e.pointerId);
    this.idle = 0;
  }
  private onMove(e: PointerEvent) {
    this.ndc(e);
    this.hovering = e.pointerType === "mouse";
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 6) return;
    d.moved = true;
    d.x = e.clientX; d.y = e.clientY;
    this.az -= dx * 0.0075;
    this.azVel = -dx * 0.0075 * 60;
    if (e.pointerType === "mouse") this.pol = Math.min(1.95, Math.max(0.35, this.pol - dy * 0.006));
    this.idle = 0;
    this.canvas.style.cursor = "grabbing";
  }
  private onUp(e: PointerEvent) {
    const d = this.drag;
    this.drag = null;
    this.canvas.style.cursor = "";
    if (!d || d.id !== e.pointerId) return;
    if (d.moved) return;
    this.azVel = 0;
    this.ndc(e);
    this.act(d.button === 2 || this.tool !== 0);
    this.idle = 0;
  }

  private tick = (now: number) => {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    const still = this.options.still;

    if (this.grow < 1) {
      this.grow = Math.min(1, this.grow + dt * 1.7);
      const k = this.grow - 1;
      this.island.scale.setScalar(Math.max(0.01, 1 + 2.7 * k * k * k + 1.7 * k * k));
    }
    if (this.starOpacity > 0) (this.bigStars.material as THREE.PointsMaterial).opacity = this.starOpacity * (0.6 + 0.4 * Math.sin(this.time * 2.3));
    if (this.night !== this.nightTarget) {
      this.night += Math.sign(this.nightTarget - this.night) * Math.min(Math.abs(this.nightTarget - this.night), dt * 1.4);
      this.applyNight();
    }
    this.idle += dt;
    if (!this.drag) {
      this.az += this.azVel * dt;
      this.azVel *= Math.exp(-dt * 4);
      if (!still && this.idle > 2.5 && !this.hovering) this.az += SPIN * dt * Math.min(1, (this.idle - 2.5) / 2);
    }
    if (!still) {
      this.island.position.y = Math.sin(this.time * 0.7) * 0.35;
      for (const cloud of this.clouds) { cloud.position.x += dt * 0.5; if (cloud.position.x > 62) cloud.position.x = -62; }
      this.stepWeather(dt);
    }

    for (let i = this.fuses.length - 1; i >= 0; i--) {
      const f = this.fuses[i];
      if (!f) continue;
      f.t -= dt;
      (f.mesh.material as THREE.MeshBasicMaterial).opacity = Math.sin(f.t * 14) > 0 ? 0.75 : 0;
      f.mesh.scale.setScalar(1 + Math.max(0, 0.35 - f.t) * 0.5);
      if (f.t <= 0) { this.fuses.splice(i, 1); this.explode(f); }
    }
    if (this.flashLife > 0) {
      this.flashLife -= dt * 4.5;
      this.flash.scale.setScalar(1 + (1 - this.flashLife) * BLAST * 1.25);
      (this.flash.material as THREE.MeshBasicMaterial).opacity = Math.max(0, this.flashLife) * 0.85;
      if (this.flashLife <= 0) this.flash.visible = false;
    }
    for (const c of this.critters) this.stepCritter(c, dt);
    this.stepParticles(dt);
    if (this.dirty) this.rebuild();

    this.shake = Math.max(0, this.shake - dt * 2.2);
    const sp = Math.sin(this.pol);
    this.camera.position.set(this.dist * sp * Math.sin(this.az) + (Math.random() - 0.5) * this.shake, this.dist * Math.cos(this.pol) - 1.5 + (Math.random() - 0.5) * this.shake, this.dist * sp * Math.cos(this.az));
    this.camera.lookAt(0, -1.5, 0);
    this.sky.rotation.y = this.az + 0.62;
    this.camera.updateMatrixWorld();

    const hit = this.hovering && !this.drag?.moved ? this.pick() : null;
    this.outline.visible = hit !== null;
    if (hit) this.outline.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
    this.hover = hit ? { x: hit.x + 0.5, z: hit.z + 0.5 } : null;

    this.render();
    if (!this.ready) { this.ready = true; this.options.onReady(); }
    this.frame = requestAnimationFrame(this.tick);
  };
  private render() { this.renderer.render(this.scene, this.camera); }
}
