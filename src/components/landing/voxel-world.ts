import * as THREE from "three";
import { B, HALF, SPAWN, ATLAS_COLS, ATLAS_ROWS, cell, generateIsland, glows, hash, inside, isOpaque, tileOf } from "./voxel-data";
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
  private clouds: THREE.Mesh[] = [];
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
  private pig = new THREE.Group();
  private pigState = { x: SPAWN[0] + 0.5, z: SPAWN[1] + 0.5, y: 0, fromX: 0, fromZ: 0, toX: 0, toZ: 0, move: 1, wait: 1, vy: 0, turn: 0, facing: 0, gone: false };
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
        shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float glow;\nvarying float vGlow;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = glow;");
        shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uGlow;\nvarying float vGlow;").replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.8, 0.55) * vGlow * uGlow;");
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
    const cloudSpots: [number, number, number, number, number][] = [[-30, 13, -34, 7, 4], [8, 16, -40, 9, 5], [36, 10, -30, 6, 4], [-8, 19, -48, 8, 5], [-40, -16, -36, 7, 4], [26, -18, -40, 8, 5], [48, 15, -38, 6, 3], [-50, 8, -44, 8, 4]];
    this.scene.add(this.sky);
    for (const [x, y, z, w, d] of cloudSpots) {
      const cloud = new THREE.Mesh(new THREE.BoxGeometry(w, 1, d), this.cloudMaterial);
      cloud.position.set(x, y, z);
      const puff = new THREE.Mesh(new THREE.BoxGeometry(w * 0.55, 1, d * 0.6), this.cloudMaterial);
      puff.position.set(w * 0.12, 1, -d * 0.1);
      cloud.add(puff);
      this.clouds.push(cloud);
      this.sky.add(cloud);
    }

    const starSpots = new Float32Array(900);
    for (let i = 0; i < 300; i++) {
      const v = new THREE.Vector3().setFromSphericalCoords(170, Math.acos(1 - 2 * hash(i, 7, 60)), hash(i, 13, 61) * Math.PI * 2);
      starSpots.set([v.x, v.y, v.z], i * 3);
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute("position", new THREE.BufferAttribute(starSpots, 3));
    this.stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({ color: 0xffffff, size: 2.4, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false }));
    this.scene.add(this.stars);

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

    this.buildPig();
    this.placePig();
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
  setNight(night: boolean) { this.nightTarget = night ? 1 : 0; if (this.options.still) { this.night = this.nightTarget; this.applyNight(); } }
  /** shift: how far right of centre the island sits; fit: share of the width it may fill; lift: how far above centre. */
  setFraming(shift: number, fit: number, lift: number) { this.shift = shift; this.fit = fit; this.lift = lift; this.resize(); }
  reset() {
    this.world = generateIsland();
    for (const f of this.fuses) this.island.remove(f.mesh);
    this.fuses = [];
    this.stats = { mined: 0, placed: 0 };
    this.options.onStats({ ...this.stats });
    this.pigState.gone = false;
    this.pigState.x = SPAWN[0] + 0.5; this.pigState.z = SPAWN[1] + 0.5; this.pigState.move = 1;
    this.pig.visible = true;
    this.placePig();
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
    for (let y = -HALF; y < HALF; y++) for (let z = -HALF; z < HALF; z++) for (let x = -HALF; x < HALF; x++) if (glows(this.get(x, y, z)) && lights.length < 240) lights.push(x + 0.5, y + 0.5, z + 0.5);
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
    const n = this.night;
    this.skyLight.intensity = 1.7 - 1.25 * n;
    this.skyLight.color.set(0xdcebff).lerp(this.colour.set(0x6f84c4), n);
    this.sun.intensity = 2.7 - 2.15 * n;
    this.sun.color.set(0xfff1d8).lerp(this.colour.set(0x9fb4ff), n);
    this.glowUniform.value = 0.1 + 1.5 * n;
    this.cloudMaterial.color.set(0xffffff).lerp(this.colour.set(0x39435e), n);
    this.cloudMaterial.opacity = 0.72 - 0.3 * n;
    (this.stars.material as THREE.PointsMaterial).opacity = n;
    (this.sunDisc.material as THREE.MeshBasicMaterial).opacity = 1 - n;
    (this.moonDisc.material as THREE.MeshBasicMaterial).opacity = n;
  }

  private buildPig() {
    const part = (w: number, h: number, d: number, colour: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color: colour }));
      m.position.set(x, y, z);
      m.castShadow = true;
      this.pig.add(m);
    };
    part(0.56, 0.44, 0.86, 0xeea0a6, 0, 0.5, 0);
    part(0.5, 0.46, 0.46, 0xf2aab0, 0, 0.66, 0.58);
    part(0.26, 0.18, 0.08, 0xd98890, 0, 0.58, 0.84);
    part(0.07, 0.07, 0.02, 0x222222, -0.15, 0.74, 0.815);
    part(0.07, 0.07, 0.02, 0x222222, 0.15, 0.74, 0.815);
    for (const [x, z] of [[-0.18, -0.28], [0.18, -0.28], [-0.18, 0.28], [0.18, 0.28]] as const) part(0.18, 0.3, 0.18, 0xe2929a, x, 0.15, z);
    part(0.4, 0.08, 0.4, 0xf3c744, 0, 0.93, 0.58);
    for (const [x, z] of [[-0.16, 0.42], [0.16, 0.42], [-0.16, 0.74], [0.16, 0.74], [0, 0.42]] as const) part(0.08, 0.1, 0.08, 0xf3c744, x, 1.01, z);
    part(0.08, 0.06, 0.02, 0xd8453a, 0, 0.93, 0.79);
    this.island.add(this.pig);
  }
  /** Height a walker stands at in this column, or null when there is no ground. */
  private ground(x: number, z: number, from = HALF - 2): number | null {
    for (let y = Math.min(from, HALF - 2); y >= -HALF; y--) if (isOpaque(this.get(x, y, z)) && !this.get(x, y + 1, z)) return y + 1;
    return null;
  }
  private placePig() {
    const p = this.pigState;
    p.y = this.ground(Math.floor(p.x), Math.floor(p.z)) ?? 2;
    p.vy = 0;
    this.pig.position.set(p.x, p.y, p.z);
  }
  private stepPig(dt: number) {
    const p = this.pigState;
    if (p.gone) return;
    const cx = Math.floor(p.x), cz = Math.floor(p.z);
    if (p.move < 1) {
      p.move = Math.min(1, p.move + dt * 1.6);
      p.x = p.fromX + (p.toX - p.fromX) * p.move;
      p.z = p.fromZ + (p.toZ - p.fromZ) * p.move;
    } else if (!this.options.still && (p.wait -= dt) < 0) {
      p.wait = 0.8 + Math.random() * 2.6;
      const here = this.ground(cx, cz, Math.ceil(p.y) + 1);
      const steps = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).filter(([dx, dz]) => {
        const there = this.ground(cx + dx, cz + dz, Math.ceil(p.y) + 2);
        return here !== null && there !== null && Math.abs(there - here) <= 1 && !this.get(cx + dx, there + 1, cz + dz);
      });
      const step = steps[Math.floor(Math.random() * steps.length)];
      if (step) {
        p.fromX = p.x; p.fromZ = p.z; p.toX = cx + step[0] + 0.5; p.toZ = cz + step[1] + 0.5; p.move = 0;
        p.facing = Math.atan2(step[0], step[1]);
        p.vy = 4.2;
      }
    }
    const floor = this.ground(Math.floor(p.x), Math.floor(p.z), Math.ceil(p.y) + 1);
    p.vy -= GRAVITY * dt;
    p.y += p.vy * dt;
    if (floor !== null && p.y <= floor) { p.y = floor; p.vy = 0; }
    if (p.y < -HALF - 6) {
      // Fell off the world: come back at the spawn point if it still exists.
      p.x = SPAWN[0] + 0.5; p.z = SPAWN[1] + 0.5; p.move = 1;
      const home = this.ground(SPAWN[0], SPAWN[1]);
      if (home === null) { p.gone = true; this.pig.visible = false; return; }
      p.y = home + 6; p.vy = 0;
    }
    if (p.turn > 0) p.turn = Math.max(0, p.turn - dt * 9);
    this.pig.position.set(p.x, p.y, p.z);
    let delta = p.facing + p.turn - this.pig.rotation.y;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    this.pig.rotation.y += p.turn > 0 ? delta : delta * Math.min(1, dt * 10);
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
    const pig = this.pig.visible ? this.raycaster.intersectObject(this.pig, true)[0] : undefined;
    if (pig && (!hit || pig.distance < hit.t)) {
      this.pigState.vy = 7; this.pigState.turn = Math.PI * 2;
      this.burst(this.pigState.x, this.pigState.y + 1.3, this.pigState.z, [0.95, 0.2, 0.25], 7, 3, 0.35);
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
      for (const cloud of this.clouds) { cloud.position.x += dt * 0.5; if (cloud.position.x > 56) cloud.position.x = -56; }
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
    this.stepPig(dt);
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

    this.render();
    if (!this.ready) { this.ready = true; this.options.onReady(); }
    this.frame = requestAnimationFrame(this.tick);
  };
  private render() { this.renderer.render(this.scene, this.camera); }
}
