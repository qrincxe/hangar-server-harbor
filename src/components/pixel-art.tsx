import { useState } from "react";

import { LIVE } from "@/lib/api/client";
import { cn } from "@/lib/utils";

// Small Minecraft-style pixel art drawn in code, so it works offline on a self-hosted panel.
// Colours here are pixel data for the drawings, not interface colours.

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

// h hair, s skin, w eye white, e eye, n nose shadow, m mouth, f fringe (hair or skin by variant)
const FACE = ["hhhhhhhh", "hhhhhhhh", "hfssssfh", "ssssssss", "swessews", "sssnnsss", "ssmmmmss", "ssssssss"] as const;

/** A generated 8×8 block-style face for a panel account. Decorative; the name is shown beside it. */
export function PixelAvatar({ name, className }: { name: string; className?: string | undefined }) {
  const seed = hash(name.toLowerCase());
  const skin = pick(SKIN, seed);
  const hair = pick(HAIR, seed >>> 5);
  const eye = pick(EYES, seed >>> 11);
  const fringe = (seed >>> 15) % 2 === 0;
  const beard = (seed >>> 17) % 4 === 0;
  const cells: { x: number; y: number; fill: string }[] = [];
  FACE.forEach((row, y) => {
    [...row].forEach((c, x) => {
      const alt = (hash(`${seed}:${x}:${y}`) & 3) === 0 ? 1 : 0;
      let fill: string = skin[alt];
      if (c === "h" || (c === "f" && fringe)) fill = hair[alt];
      else if (c === "w") fill = "#f4f4f0";
      else if (c === "e") fill = eye;
      else if (c === "n") fill = skin[1];
      else if (c === "m") fill = beard ? hair[1] : "#6e3f33";
      if (beard && y === 7 && x > 0 && x < 7) fill = hair[alt];
      cells.push({ x, y, fill });
    });
  });
  return (
    <svg viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true" className={cn("pixel-tile size-8 shrink-0", className)}>
      {cells.map((c) => (
        <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width={1} height={1} fill={c.fill} />
      ))}
    </svg>
  );
}

/** A generated 16×32 full-body Minecraft character for offline or demo inventory screens. */
function PixelBody({ name, className }: { name: string; className?: string | undefined }) {
  const seed = hash(name.toLowerCase());
  const skin = pick(SKIN, seed);
  const hair = pick(HAIR, seed >>> 5);
  const eye = pick(EYES, seed >>> 11);
  const shirt = pick(SHIRT, seed >>> 13);
  const pants = pick(PANTS, seed >>> 19);
  const fringe = (seed >>> 15) % 2 === 0;
  const beard = (seed >>> 17) % 4 === 0;
  const cells: { x: number; y: number; fill: string }[] = [];
  FACE.forEach((row, y) => {
    [...row].forEach((c, x) => {
      const alt = (hash(`${seed}:${x}:${y}`) & 3) === 0 ? 1 : 0;
      let fill: string = skin[alt];
      if (c === "h" || (c === "f" && fringe)) fill = hair[alt];
      else if (c === "w") fill = "#f4f4f0";
      else if (c === "e") fill = eye;
      else if (c === "n") fill = skin[1];
      else if (c === "m") fill = beard ? hair[1] : "#6e3f33";
      if (beard && y === 7 && x > 0 && x < 7) fill = hair[alt];
      cells.push({ x: x + 4, y, fill });
    });
  });
  for (let y = 8; y < 20; y++) {
    for (let x = 0; x < 16; x++) {
      const arm = x < 4 || x >= 12;
      const shade = x === 0 || x === 15 || x === 4 || x === 11 || y === 19 ? 1 : 0;
      const fill = arm && y >= 12 ? skin[shade] : shirt[shade];
      cells.push({ x, y, fill });
    }
  }
  for (let y = 20; y < 32; y++) {
    for (let x = 4; x < 12; x++) {
      const shade = x === 4 || x === 7 || x === 8 || x === 11 ? 1 : 0;
      cells.push({ x, y, fill: y >= 30 ? SHOES[shade] : pants[shade] });
    }
  }
  return (
    <svg viewBox="0 0 16 32" shapeRendering="crispEdges" aria-hidden="true" className={cn("h-[88%] w-auto max-w-[88%]", className)}>
      {cells.map((c) => (
        <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width={1} height={1} fill={c.fill} />
      ))}
    </svg>
  );
}

/**
 * A Minecraft player's 3D full-body character. A real panel loads the player's actual 3D skin
 * render from mc-heads.net; the demo preview and any failed load fall back to a drawn character.
 */
export function PlayerBody({ name, className }: { name: string; className?: string | undefined }) {
  const [failed, setFailed] = useState(false);
  if (!LIVE || failed) return <PixelBody name={name} className={className} />;
  return (
    <img
      src={`https://mc-heads.net/body/${encodeURIComponent(name)}/180`}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn("h-[90%] w-auto max-w-[90%] object-contain [image-rendering:pixelated]", className)}
    />
  );
}

/**
 * A Minecraft player's head. A real panel loads the player's actual skin from mc-heads.net by
 * player name; the demo preview and any failed load fall back to a generated face.
 */
export function PlayerHead({ name, className }: { name: string; className?: string | undefined }) {
  const [failed, setFailed] = useState(false);
  if (!LIVE || failed) return <PixelAvatar name={name} className={className} />;
  return (
    <img
      src={`https://mc-heads.net/avatar/${encodeURIComponent(name)}/64`}
      alt=""
      width={64}
      height={64}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn("pixel-tile size-8 shrink-0 [image-rendering:pixelated]", className)}
    />
  );
}

type Palette = readonly [string, ...string[]];
const GRASS: Palette = ["#5d9b3a", "#6aad42", "#4f8a30", "#74b84a"];
const DIRT: Palette = ["#8a5f3c", "#7a5233", "#96694a", "#6e4a2e"];
const BLOCKS: Record<string, Palette> = {
  paper: ["#e8e6df", "#d6d3ca", "#f3f1eb", "#c5c2b8"],
  purpur: ["#a77aa8", "#96699a", "#b68bb7", "#8a5d8c"],
  spigot: ["#d98a2b", "#c77a20", "#e89b3d", "#b56c18"],
  fabric: ["#d8c9a3", "#c9b98f", "#e3d6b4", "#bba978"],
  forge: ["#4a4e57", "#3d4149", "#585d67", "#33363d"],
  neoforge: ["#d4622b", "#c05423", "#e07540", "#a8481c"],
  quilt: ["#7b5bd6", "#9a4fb8", "#5a6fd8", "#b06ad0"],
};
const STONE: Palette = ["#7d7d7d", "#6f6f6f", "#8a8a8a", "#666666"];

/** A block tile per server software: grass for Vanilla, its own material for each of the others. */
export function BlockIcon({ software, className }: { software: string; className?: string | undefined }) {
  const grass = software === "vanilla";
  const palette = BLOCKS[software] ?? STONE;
  const cells: { x: number; y: number; fill: string }[] = [];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const n = hash(`${software}:${x}:${y}`);
      const top = grass && (y < 2 || (y === 2 && n % 3 !== 0) || (y === 3 && n % 5 === 0));
      cells.push({ x, y, fill: pick(grass ? (top ? GRASS : DIRT) : palette, n >>> 3) });
    }
  }
  return (
    <svg viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true" className={cn("pixel-tile size-8 shrink-0", className)}>
      {cells.map((c) => (
        <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width={1} height={1} fill={c.fill} />
      ))}
    </svg>
  );
}
