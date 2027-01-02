import { useEffect, useRef, useState } from "react";
import { RotateCw } from "@/components/icons";
import { ItemIcon } from "@/components/players/item-icon";
import { Tip } from "@/components/tip";
import { VoxelWorld } from "./voxel-world";
import { BLOCK_NAME, HOTBAR, blockIcon } from "./voxel-icons";

/** The island in the hero: drag to look around, mine with the pickaxe, build with the blocks. */
export default function LandingWorld({ night, onNight, onFail }: { night: boolean; onNight: (night: boolean) => void; onFail: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const world = useRef<VoxelWorld | null>(null);
  const [ready, setReady] = useState(false);
  const [tool, setTool] = useState(0);
  const [stats, setStats] = useState({ mined: 0, placed: 0 });
  const [icons, setIcons] = useState<Record<number, string>>({});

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
    setIcons(Object.fromEntries(HOTBAR.map((id) => [id, blockIcon(id)])));
    const wide = window.matchMedia("(min-width: 1024px)");
    const frame = () => made.setFraming(wide.matches ? 0.2 : 0, wide.matches ? 0.46 : 0.8, wide.matches ? 0.03 : 0.03);
    frame();
    wide.addEventListener("change", frame);
    const keys = (e: KeyboardEvent) => {
      const slot = Number(e.key);
      const target = e.target as HTMLElement | null;
      if (!Number.isInteger(slot) || slot < 1 || slot > HOTBAR.length + 1 || e.ctrlKey || e.metaKey || e.altKey) return;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      const box = stage.current?.getBoundingClientRect();
      if (!box || box.bottom < 80 || box.top > window.innerHeight) return;
      setTool(slot === 1 ? 0 : HOTBAR[slot - 2] ?? 0);
    };
    window.addEventListener("keydown", keys);
    return () => { wide.removeEventListener("change", frame); window.removeEventListener("keydown", keys); world.current = null; made.dispose(); };
  }, [onFail]);

  useEffect(() => { world.current?.setTool(tool); }, [tool]);
  useEffect(() => { world.current?.setNight(night); }, [night, ready]);

  const slots = [0, ...HOTBAR];
  return (
    <div ref={stage} className="landing-stage" data-scene-ready={ready ? "" : undefined}>
      <canvas ref={canvas} role="img" aria-label="A small floating Minecraft-style island. Drag to turn it, click blocks to mine them, or pick a block below to build." />
      <div className="landing-hud" data-ready={ready}>
        <div className="landing-hud-actions">
          <button type="button" className="landing-hud-chip" aria-pressed={night} onClick={() => onNight(!night)}>
            <span className={night ? "landing-moon" : "landing-sun"} aria-hidden="true" />{night ? "Night" : "Day"}
          </button>
          <button type="button" className="landing-hud-chip" onClick={() => world.current?.reset()}><RotateCw className="size-3.5" />Reset world</button>
        </div>
        <div className="landing-hud-bottom">
        <p className="landing-hud-hint">{tool === 0 ? "Drag to look around · click a block to mine it" : tool === 15 ? "Click to place TNT · then stand back" : `Click to place ${BLOCK_NAME[tool] ?? "a block"} · drag to look around`}</p>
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
        <p className="landing-hud-stats" aria-live="polite">{stats.mined} mined · {stats.placed} placed</p>
        </div>
      </div>
    </div>
  );
}
