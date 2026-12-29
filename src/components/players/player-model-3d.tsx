import { useEffect, useRef, useState } from "react";
import { IdleAnimation, SkinViewer } from "skinview3d";

import { PlayerBody } from "@/components/pixel-art";
import { LIVE } from "@/lib/api/client";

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

/** Interactive 3D Minecraft character inside the inventory well: drag to spin 360°. */
export default function PlayerModel3D({ name }: { name: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);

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