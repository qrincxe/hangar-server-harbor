import { useEffect, useRef, useState } from "react";
import { IdleAnimation, SkinViewer } from "skinview3d";
import { BoxGeometry, CanvasTexture, Color, DoubleSide, Group, InstancedMesh, Mesh, MeshStandardMaterial, NearestFilter, Object3D, SRGBColorSpace, Texture } from "three";

import { PlayerBody } from "@/components/pixel-art";
import { drawing } from "@/components/players/item-icon";
import { LIVE } from "@/lib/api/client";
import { textureKey, textureSources } from "@/lib/item-textures";

// Loaded only inside ClientOnly so SSR and tests never touch WebGL.

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function pick<T>(list: readonly [T, ...T[]], n: number): T {
  return list[n % list.length] ?? list[0];
}

type Shade = readonly [string, string];
type Shades = readonly [Shade, ...Shade[]];
const SKIN: Shades = [["#c68e6b", "#b97f5e"], ["#e0ac8a", "#d39c7a"], ["#8d5a3c", "#7f4f34"], ["#f1c9a5", "#e4b992"], ["#a8714c", "#9a6442"]];
const HAIR: Shades = [["#3b2413", "#2e1b0d"], ["#222226", "#17171a"], ["#b8862f", "#a37424"], ["#7a3b1d", "#6a3117"], ["#d9d4c7", "#c4bfb2"], ["#4c7a34", "#3f682a"]];
const EYES: readonly [string, ...string[]] = ["#3b5bdb", "#2f9e44", "#5c3a1e", "#7048e8", "#1098ad"];
const SHIRT: Shades = [["#18a0a8", "#13858c"], ["#5d9b3a", "#4c802e"], ["#b84339", "#99362d"], ["#4768b8", "#3a5699"], ["#c28b2c", "#a37322"], ["#7a54a8", "#65448c"]];
const PANTS: Shades = [["#3b4b8a", "#2f3d73"], ["#3d3f47", "#303238"], ["#5c4a38", "#4a3b2c"], ["#2f5e4e", "#254c3f"]];
const SHOES: Shade = ["#3b3b40", "#2b2b30"];
const FACE = ["hhhhhhhh", "hhhhhhhh", "hfssssfh", "ssssssss", "swessews", "sssnnsss", "ssmmmmss", "ssssssss"] as const;

/** Builds a valid 64×64 Minecraft skin texture for offline or preview players. */
function buildFallbackSkin(name: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const seed = hash(name.toLowerCase());
  const skin = pick(SKIN, seed);
  const hair = pick(HAIR, seed >>> 5);
  const eye = pick(EYES, seed >>> 11);
  const shirt = pick(SHIRT, seed >>> 13);
  const pants = pick(PANTS, seed >>> 19);
  const fringe = (seed >>> 15) % 2 === 0;
  const beard = (seed >>> 17) % 4 === 0;

  const fillNoise = (x0: number, y0: number, w: number, h: number, shade: Shade) => {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        ctx.fillStyle = shade[(hash(`${seed}:${x0 + x}:${y0 + y}`) & 3) === 0 ? 1 : 0];
        ctx.fillRect(x0 + x, y0 + y, 1, 1);
      }
    }
  };

  // Head: top, bottom, right, left, back, then front face.
  fillNoise(8, 0, 8, 8, hair);
  fillNoise(16, 0, 8, 8, skin);
  fillNoise(0, 8, 8, 8, skin);
  fillNoise(0, 8, 8, 3, hair);
  fillNoise(0, 11, 2, 2, hair);
  fillNoise(16, 8, 8, 8, skin);
  fillNoise(16, 8, 8, 3, hair);
  fillNoise(22, 11, 2, 2, hair);
  fillNoise(24, 8, 8, 8, hair);
  fillNoise(24, 14, 8, 2, skin);
  FACE.forEach((row, y) => {
    [...row].forEach((c, x) => {
      const alt = (hash(`${seed}:${x}:${y}`) & 3) === 0 ? 1 : 0;
      let color: string = skin[alt];
      if (c === "h" || (c === "f" && fringe)) color = hair[alt];
      else if (c === "w") color = "#f4f4f0";
      else if (c === "e") color = eye;
      else if (c === "n") color = skin[1];
      else if (c === "m") color = beard ? hair[1] : "#6e3f33";
      if (beard && y === 7 && x > 0 && x < 7) color = hair[alt];
      ctx.fillStyle = color;
      ctx.fillRect(8 + x, 8 + y, 1, 1);
    });
  });

  // Torso (8×12×4 at 16,16)
  fillNoise(20, 16, 16, 4, shirt);
  fillNoise(16, 20, 24, 12, shirt);
  ctx.fillStyle = skin[1];
  ctx.fillRect(23, 20, 2, 1);

  // Right arm (40,16) and left arm (32,48)
  for (const [ax, ay] of [[40, 16], [32, 48]] as const) {
    fillNoise(ax + 4, ay, 4, 4, shirt);
    fillNoise(ax + 8, ay, 4, 4, skin);
    fillNoise(ax, ay + 4, 16, 4, shirt);
    fillNoise(ax, ay + 8, 16, 8, skin);
  }

  // Right leg (0,16) and left leg (16,48)
  for (const [lx, ly] of [[0, 16], [16, 48]] as const) {
    fillNoise(lx + 4, ly, 4, 4, pants);
    fillNoise(lx + 8, ly, 4, 4, SHOES);
    fillNoise(lx, ly + 4, 16, 10, pants);
    fillNoise(lx, ly + 14, 16, 2, SHOES);
  }

  return canvas;
}

// ---- Armor and held items -------------------------------------------------------------------

const ARMOR_COLOUR: Record<string, string> = {
  leather: "#a0653f", chainmail: "#a4a8ab", iron: "#dcdcdc", golden: "#f5d23c", diamond: "#4ee3d8",
  netherite: "#4b4548", turtle: "#47a54b", copper: "#c96f4f",
};

function armorMaterial_(id: string, piece: string): string | null {
  const key = textureKey(id);
  if (!key.endsWith(`_${piece}`)) return null;
  const material = key.slice(0, -piece.length - 1);
  return ARMOR_COLOUR[material] ? material : null;
}

// The game's own armor artwork, as it is wrapped around the player model in Minecraft.
const ARMOR_ART = "https://cdn.jsdelivr.net/gh/InventivetalentDev/minecraft-assets@1.21.11/assets/minecraft/textures/entity/equipment";
const ARMOR_FILE: Record<string, string> = {
  leather: "leather", chainmail: "chainmail", iron: "iron", golden: "gold", diamond: "diamond",
  netherite: "netherite", turtle: "turtle_scute", copper: "copper",
};
const artCache = new Map<string, Promise<HTMLImageElement | null>>();

function armorArt(material: string, leggings: boolean): Promise<HTMLImageElement | null> {
  const file = ARMOR_FILE[material];
  if (!file) return Promise.resolve(null);
  const url = `${ARMOR_ART}/${leggings ? "humanoid_leggings" : "humanoid"}/${file}.png`;
  const known = artCache.get(url);
  if (known) return known;
  const job = loadImage(url).then((img) => (img.naturalWidth === 64 && img.naturalHeight === 32 ? img : null), () => null);
  artCache.set(url, job);
  return job;
}

interface Part { parent: Object3D; size: [number, number, number]; uv: [number, number]; y: number; z?: number; mirror?: boolean }

/** Maps a box onto the 64×32 armor sheet the way Minecraft's player model does. */
function setArmorUVs(box: BoxGeometry, u: number, v: number, w: number, h: number, d: number) {
  const face = (x1: number, y1: number, x2: number, y2: number): [number, number][] => [
    [x1 / 64, 1 - y1 / 32], [x2 / 64, 1 - y1 / 32], [x1 / 64, 1 - y2 / 32], [x2 / 64, 1 - y2 / 32],
  ];
  const bottom = face(u + w + d, v, u + w * 2 + d, v + d);
  const faces = [
    face(u + w + d, v + d, u + w + d * 2, v + h + d), // +x
    face(u, v + d, u + d, v + d + h), // -x
    face(u + d, v, u + w + d, v + d), // top
    [bottom[2], bottom[3], bottom[0], bottom[1]], // bottom
    face(u + d, v + d, u + w + d, v + d + h), // front
    face(u + w + d * 2, v + d, u + w * 2 + d * 2, v + h + d), // back
  ];
  const attr = box.getAttribute("uv");
  faces.flat().forEach((uv, i) => {
    if (uv) attr.setXY(i, uv[0], uv[1]);
  });
  attr.needsUpdate = true;
}

function wornPart(img: HTMLImageElement, material: string, part: Part, inflate: number): Mesh {
  const [w, h, d] = part.size;
  const box = new BoxGeometry(w + inflate * 2, h + inflate * 2, d + inflate * 2);
  setArmorUVs(box, part.uv[0], part.uv[1], w, h, d);
  const map = new Texture(img);
  map.magFilter = NearestFilter;
  map.minFilter = NearestFilter;
  map.colorSpace = SRGBColorSpace;
  map.needsUpdate = true;
  // Leather armor is stored grey and dyed by the game; undyed leather is this brown.
  const mesh = new Mesh(box, new MeshStandardMaterial({ map, alphaTest: 0.5, side: DoubleSide, color: material === "leather" ? "#a06540" : "#ffffff" }));
  mesh.position.set(0, part.y, part.z ?? 0);
  if (part.mirror) mesh.scale.x = -1;
  part.parent.add(mesh);
  return mesh;
}

/** A small speckled armor texture in one material's colour; `visor` cuts the face opening of a helmet. */
function armorMaterial(colour: string, visor = false): MeshStandardMaterial {
  const canvas = document.createElement("canvas");
  canvas.width = 8;
  canvas.height = 8;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const base = new Color(colour);
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        if (visor && y >= 4 && x >= 1 && x <= 6) continue;
        const edge = x === 0 || y === 0 || x === 7 || y === 7;
        const tone = edge ? 0.72 : (hash(`${colour}:${x}:${y}`) & 3) === 0 ? 0.86 : 1;
        ctx.fillStyle = `#${base.clone().multiplyScalar(tone).getHexString()}`;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  const map = new CanvasTexture(canvas);
  map.magFilter = NearestFilter;
  map.minFilter = NearestFilter;
  map.colorSpace = SRGBColorSpace;
  return new MeshStandardMaterial({ map, transparent: visor, alphaTest: visor ? 0.5 : 0 });
}

function plate(parent: Object3D, size: [number, number, number], y: number, colour: string, visor = false): Mesh {
  const plain = armorMaterial(colour);
  // Box faces are ordered +x, -x, +y, -y, +z (the front), -z.
  const mesh = new Mesh(new BoxGeometry(...size), visor ? [plain, plain, plain, plain, armorMaterial(colour, true), plain] : plain);
  mesh.position.y = y;
  parent.add(mesh);
  return mesh;
}

const pixelCache = new Map<string, Promise<ImageData | null>>();

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image"));
    img.src = url;
  });
}

/** The 16×16 pixels of an item: the game's texture where a source allows it, else the drawn icon. */
function itemPixels(id: string): Promise<ImageData | null> {
  const known = pixelCache.get(id);
  if (known) return known;
  const job = (async () => {
    const urls = [...textureSources(id).filter((u) => u.includes("project-crafting.github.io")), drawing(id)];
    for (const url of urls) {
      try {
        const img = await loadImage(url);
        const canvas = document.createElement("canvas");
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return null;
        ctx.imageSmoothingEnabled = false;
        if (url.startsWith("data:")) ctx.drawImage(img, 0, 0, 16, 16);
        else {
          if (img.naturalWidth > img.naturalHeight) continue; // a model sheet, not an icon
          ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalWidth, 0, 0, 16, 16);
        }
        return ctx.getImageData(0, 0, 16, 16);
      } catch {
        // try the next source
      }
    }
    return null;
  })();
  pixelCache.set(id, job);
  return job;
}

/** A held item as the game shows it: a block as a small cube, anything else as its sprite one pixel thick. */
function heldItem(pixels: ImageData): Object3D {
  const { data } = pixels;
  let solid = 0;
  for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 0) > 127) solid++;
  const holder = new Group();
  if (solid === 256) {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 16;
    canvas.getContext("2d")?.putImageData(pixels, 0, 0);
    const map = new CanvasTexture(canvas);
    map.magFilter = NearestFilter;
    map.minFilter = NearestFilter;
    map.colorSpace = SRGBColorSpace;
    const cube = new Mesh(new BoxGeometry(4.5, 4.5, 4.5), new MeshStandardMaterial({ map }));
    cube.position.set(0, -1.5, 2.2);
    holder.add(cube);
    return holder;
  }
  const size = 0.72;
  const mesh = new InstancedMesh(new BoxGeometry(size, size, size), new MeshStandardMaterial(), solid);
  const spot = new Object3D();
  const colour = new Color();
  let n = 0;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const i = (y * 16 + x) * 4;
      if ((data[i + 3] ?? 0) <= 127) continue;
      // The grip of a tool sits near the sprite's bottom-left corner, so that point goes in the hand.
      spot.position.set((x - 4) * size, (11 - y) * size, 0);
      spot.updateMatrix();
      mesh.setMatrixAt(n, spot.matrix);
      mesh.setColorAt(n, colour.setRGB((data[i] ?? 0) / 255, (data[i + 1] ?? 0) / 255, (data[i + 2] ?? 0) / 255, SRGBColorSpace));
      n++;
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  // Turn the sprite side-on so it points forward from the hand, as a held sword does.
  mesh.rotation.y = -Math.PI / 2;
  holder.add(mesh);
  return holder;
}

function disposeAll(objects: Object3D[]) {
  for (const root of objects) {
    root.removeFromParent();
    root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.geometry.dispose();
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m instanceof MeshStandardMaterial) m.map?.dispose();
        m.dispose();
      }
    });
  }
}

/** Puts the worn armor and both held items on the character. Returns what it added, for removal. */
function dress(viewer: SkinViewer, gear: string, alive: () => boolean): Object3D[] {
  const [head = "", chest = "", legs = "", feet = "", main = "", off = ""] = gear.split("|");
  const skin = viewer.playerObject.skin;
  const added: Object3D[] = [];
  const arms = [skin.rightArm.innerLayer.parent ?? skin.rightArm, skin.leftArm.innerLayer.parent ?? skin.leftArm] as const;
  const legParts = [skin.rightLeg.innerLayer.parent ?? skin.rightLeg, skin.leftLeg.innerLayer.parent ?? skin.leftLeg] as const;

  const wear = (id: string, piece: string, parts: Part[], fallback: (colour: string) => Mesh[]) => {
    const material = armorMaterial_(id, piece);
    if (!material) return;
    const inflate = piece === "leggings" ? 0.5 : 1;
    void armorArt(material, piece === "leggings").then((img) => {
      if (!alive()) return;
      if (img) parts.forEach((part) => added.push(wornPart(img, material, part, inflate)));
      else added.push(...fallback(ARMOR_COLOUR[material] ?? "#dcdcdc"));
    });
  };
  const [rightArm, leftArm] = arms;
  const [rightLeg, leftLeg] = legParts;
  // Where each part sits on the game's 64×32 armor sheet; left limbs reuse the right ones mirrored.
  const armParts: Part[] = [
    { parent: rightArm, size: [4, 12, 4], uv: [40, 16], y: 0.03 },
    { parent: leftArm, size: [4, 12, 4], uv: [40, 16], y: 0.03, mirror: true },
  ];
  const legPartsOf = (lift: number): Part[] => [
    { parent: rightLeg, size: [4, 12, 4], uv: [0, 16], y: lift },
    { parent: leftLeg, size: [4, 12, 4], uv: [0, 16], y: lift, z: 0.03, mirror: true },
  ];
  wear(head, "helmet", [{ parent: skin.head, size: [8, 8, 8], uv: [0, 0], y: 4 }], (c) => [plate(skin.head, [10, 10, 10], 4, c, true)]);
  wear(chest, "chestplate", [{ parent: skin.body, size: [8, 12, 4], uv: [16, 16], y: 0 }, ...armParts], (c) => [
    plate(skin.body, [9.4, 12.9, 5.4], 0, c),
    ...arms.map((arm) => plate(arm, [5.4, 6.4, 5.4], 3.3, c)),
  ]);
  wear(legs, "leggings", [{ parent: skin.body, size: [8, 12, 4], uv: [16, 16], y: 0 }, ...legPartsOf(0)], (c) => [
    plate(skin.body, [9, 3.6, 5], -4.5, c),
    ...legParts.map((leg, i) => plate(leg, [4.9, 9, 4.9], 1.7 + i * 0.02, c)),
  ]);
  wear(feet, "boots", legPartsOf(-0.02), (c) => legParts.map((leg, i) => plate(leg, [5.5, 4.6, 5.5], -4 - i * 0.02, c)));

  [main, off].forEach((id, i) => {
    const arm = arms[i];
    if (!id || !arm) return;
    void itemPixels(id).then((pixels) => {
      if (!pixels || !alive()) return;
      const item = heldItem(pixels);
      item.position.set(0, -5, 0.8);
      arm.add(item);
      added.push(item);
    });
  });
  return added;
}

/** Interactive 3D Minecraft character inside the inventory well: drag to spin 360°. */
export default function PlayerModel3D({ name, gear = "" }: { name: string; gear?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const [viewerReady, setViewerReady] = useState<SkinViewer | null>(null);

  useEffect(() => {
    if (!viewerReady || viewerReady.disposed) return;
    let live = true;
    const added = dress(viewerReady, gear, () => live && !viewerReady.disposed);
    return () => {
      live = false;
      disposeAll(added);
    };
  }, [viewerReady, gear]);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;

    let viewer: SkinViewer;
    try {
      const rect = host.getBoundingClientRect();
      viewer = new SkinViewer({
        canvas,
        width: Math.max(80, Math.round(rect.width)),
        height: Math.max(100, Math.round(rect.height)),
        fov: 40,
        zoom: 0.88,
      });
    } catch {
      setFailed(true);
      return;
    }

    setViewerReady(viewer);
    viewer.controls.enableZoom = false;
    viewer.controls.enablePan = false;
    viewer.playerObject.rotation.y = 0.25;

    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (!reduced) {
      const idle = new IdleAnimation();
      idle.speed = 0.6;
      viewer.animation = idle;
    }

    let cancelled = false;
    const fallback = () => {
      if (!cancelled && !viewer.disposed) viewer.loadSkin(buildFallbackSkin(name));
    };
    if (LIVE) {
      viewer.loadSkin(`https://mc-heads.net/skin/${encodeURIComponent(name)}`).catch(fallback);
    } else {
      fallback();
    }

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || viewer.disposed) return;
      const w = Math.max(80, Math.round(entry.contentRect.width));
      const h = Math.max(100, Math.round(entry.contentRect.height));
      viewer.setSize(w, h);
    });
    ro.observe(host);

    return () => {
      cancelled = true;
      ro.disconnect();
      setViewerReady(null);
      viewer.dispose();
    };
  }, [name]);

  if (failed) return <PlayerBody name={name} />;

  return (
    <div ref={hostRef} className="size-full cursor-grab active:cursor-grabbing" title="Drag to rotate">
      <canvas ref={canvasRef} className="block size-full touch-none" aria-label={`${name} 3D character`} />
    </div>
  );
}