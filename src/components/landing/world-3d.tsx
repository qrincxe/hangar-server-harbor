import { useEffect, useRef, useState } from "react";
import { RotateCw } from "@/components/icons";
import { ItemIcon } from "@/components/players/item-icon";
import { Tip } from "@/components/tip";
import { VoxelWorld } from "./voxel-world";
import { B, WORLD_KINDS } from "./voxel-data";
import type { WorldKind } from "./voxel-data";
import { BLOCK_NAME, WORLDS, blockIcon } from "./voxel-icons";

interface Props { night: boolean; onNight: (night: boolean) => void; world: WorldKind; onWorld: (world: WorldKind) => void; onFail: () => void }

/** The island in the hero: drag to look around, mine with the pickaxe, build with the blocks, or travel to another world. */
export default function LandingWorld({ night, onNight, world: kind, onWorld, onFail }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const world = useRef<VoxelWorld | null>(null);
  const hotbar = useRef<readonly number[]>(WORLDS[kind].hotbar);
  const [ready, setReady] = useState(false);
  const [tool, setTool] = useState(0);
  const [stats, setStats] = useState({ mined: 0, placed: 0 });
  const [icons, setIcons] = useState<Record<number, string>>({});
  const place = WORLDS[kind];
  hotbar.current = place.hotbar;

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let made: VoxelWorld;
    try {
      made = new VoxelWorld(el, { still: window.matchMedia("(prefers-reduced-motion: reduce)").matches, onStats: setStats, onReady: () => setReady(true) });
    } catch {
      onFail();
      return;
    }
    world.current = made;
    const ids = new Set(WORLD_KINDS.flatMap((k) => [...WORLDS[k].hotbar, WORLDS[k].block]));
    setIcons(Object.fromEntries([...ids].map((id) => [id, blockIcon(id)])));
    const wide = window.matchMedia("(min-width: 1024px)");
    const frame = () => made.setFraming(wide.matches ? 0.2 : 0, wide.matches ? 0.46 : 0.8, 0.03);
    frame();
    wide.addEventListener("change", frame);
    const keys = (e: KeyboardEvent) => {
      const slot = Number(e.key);
      const target = e.target as HTMLElement | null;
      if (!Number.isInteger(slot) || slot < 1 || slot > hotbar.current.length + 1 || e.ctrlKey || e.metaKey || e.altKey) return;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      const box = stage.current?.getBoundingClientRect();
      if (!box || box.bottom < 80 || box.top > window.innerHeight) return;
      setTool(slot === 1 ? 0 : hotbar.current[slot - 2] ?? 0);
    };
    window.addEventListener("keydown", keys);
    return () => { wide.removeEventListener("change", frame); window.removeEventListener("keydown", keys); world.current = null; made.dispose(); };
  }, [onFail]);

  useEffect(() => { world.current?.setTool(tool); }, [tool]);
  useEffect(() => { world.current?.setNight(night); }, [night, ready]);
  useEffect(() => { world.current?.setWorld(kind); setTool(0); }, [kind, ready]);

  const slots = [0, ...place.hotbar];
  return (
    <div ref={stage} className="landing-stage" data-scene-ready={ready ? "" : undefined}>
      <canvas ref={canvas} role="img" aria-label={`A small floating block island: ${place.name}. Drag to turn it, click blocks to mine them, or pick a block below to build. A pig, a cat and a dog live on it.`} />
      <div className="landing-hud" data-ready={ready}>
        <div className="landing-hud-actions">
          <div className="landing-worlds" role="radiogroup" aria-label="World">
            {WORLD_KINDS.map((k) => (
              <Tip key={k} label={`${WORLDS[k].name}: ${WORLDS[k].about}`} side="bottom">
                <button type="button" role="radio" aria-checked={kind === k} aria-label={WORLDS[k].name} className="mc-slot landing-world-slot" data-selected={kind === k} onClick={() => onWorld(k)}>
                  {icons[WORLDS[k].block] ? <img src={icons[WORLDS[k].block]} alt="" width={48} height={48} draggable={false} /> : null}
                </button>
              </Tip>
            ))}
          </div>
          <div className="landing-hud-row">
            {place.daylight && <button type="button" className="landing-hud-chip" aria-pressed={night} onClick={() => onNight(!night)}>
              <span className={night ? "landing-moon" : "landing-sun"} aria-hidden="true" />{night ? "Night" : "Day"}
            </button>}
            <button type="button" className="landing-hud-chip" onClick={() => world.current?.reset()}><RotateCw className="size-3.5" />Reset world</button>
          </div>
          <p className="landing-world-name" aria-live="polite">{place.name}</p>
        </div>
        <div className="landing-hud-bottom">
          <p className="landing-hud-hint">{tool === 0 ? "Drag to look around · click a block to mine it" : tool === B.TNT ? "Click to place TNT · then stand back" : `Click to place ${BLOCK_NAME[tool] ?? "a block"} · drag to look around`}</p>
          <div className="landing-hotbar" role="toolbar" aria-label="Hotbar">
            {slots.map((id, i) => {
              const label = id === 0 ? "Pickaxe: mine blocks" : `Place ${BLOCK_NAME[id] ?? "block"}`;
              return (
                <Tip key={id} label={`${label} (${i + 1})`} side="top">
                  <button type="button" className="mc-slot landing-slot" data-selected={tool === id} aria-pressed={tool === id} aria-label={label} onClick={() => setTool(id)}>
                    {id === 0 ? <ItemIcon id="diamond_pickaxe" className="size-7" /> : icons[id] ? <img src={icons[id]} alt="" width={48} height={48} draggable={false} /> : null}
                    <span className="mc-count landing-slot-key">{i + 1}</span>
                  </button>
                </Tip>
              );
            })}
          </div>
          <p className="landing-hud-stats" aria-live="polite">{stats.mined} mined · {stats.placed} placed · pet the animals</p>
        </div>
      </div>
    </div>
  );
}
