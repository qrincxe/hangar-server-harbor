import { Suspense, lazy, useMemo, useRef, useState } from "react";
import { ClientOnly } from "@tanstack/react-router";

import { Confirm } from "@/components/confirm";
import { Plus, RefreshCw, Trash2, X } from "@/components/icons";
import { PlayerBody } from "@/components/pixel-art";

const PlayerModel3D = lazy(() => import("@/components/players/player-model-3d"));
import { ItemIcon } from "@/components/players/item-icon";
import { AddItemDialog } from "@/components/players/item-picker";
import { maxStack } from "@/lib/item-textures";
import { SlotTooltip } from "@/components/players/slot-tooltip";
import type { PlayerAct } from "@/components/players/use-player";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ItemStack, PlayerDetail } from "@/lib/api/types";
import { SLOTS, itemLabel, maxDurability, slotLabel } from "@/lib/players";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

const GHOST: Record<string, string> = {
  "armor.head": "leather_helmet", "armor.chest": "leather_chestplate", "armor.legs": "leather_leggings", "armor.feet": "leather_boots", "weapon.offhand": "shield",
};

function describe(item: ItemStack): string {
  const name = item.name ?? itemLabel(item.id);
  return item.count > 1 ? `${name} ×${item.count}` : name;
}

function Slot({ slot, item, selected, editable, onPick }: {
  slot: string;
  item: ItemStack | undefined;
  selected: boolean;
  editable: boolean;
  onPick: (slot: string) => void;
}) {
  const max = item ? maxDurability(item.id) : null;
  const left = item && max && item.damage !== null ? Math.max(0, 1 - item.damage / max) : null;
  const ghost = GHOST[slot];
  const body = (
    <>
      {item ? (
        <ItemIcon id={item.id} enchanted={item.enchanted} className="absolute inset-[12%] size-auto" />
      ) : ghost ? (
        <ItemIcon id={ghost} className="absolute inset-[16%] size-auto opacity-30 brightness-0" />
      ) : null}
      {item && item.count > 1 ? <span className="mc-count absolute right-[6%] bottom-[4%] text-[clamp(11px,3vw,17px)]">{item.count}</span> : null}
      {left !== null && left < 1 ? (
        <span className="absolute inset-x-[12%] bottom-[9%] h-[6%] min-h-[2px] bg-black">
          <span className="block h-1/2 min-h-px" style={{ width: `${left * 100}%`, backgroundColor: `hsl(${Math.round(left * 120)} 100% 50%)` }} />
        </span>
      ) : null}
    </>
  );
  const label = `${slotLabel(slot)}: ${item ? describe(item) : "empty"}`;
  if (!editable && !item) return <div className="mc-slot" role="img" aria-label={label}>{body}</div>;
  return (
    <button
      type="button"
      className="mc-slot cursor-pointer disabled:cursor-default"
      data-selected={selected}
      data-slot-name={slot}
      data-tip={item ? slot : undefined}
      aria-label={label}
      aria-pressed={item ? selected : undefined}
      disabled={!editable}
      onClick={() => onPick(slot)}
    >
      {body}
    </button>
  );
}

/** What the game's tooltip says about one stack. */
function StackTip({ item }: { item: ItemStack }) {
  const max = maxDurability(item.id);
  return (
    <>
      <span className={cn("block", item.name && "italic")} {...(item.enchanted ? { "data-enchanted": "" } : {})}>{item.name ?? itemLabel(item.id)}</span>
      {item.name ? <span data-dim className="block">{itemLabel(item.id)}</span> : null}
      {item.enchanted ? <span data-dim className="block">Enchanted</span> : null}
      {max && item.damage !== null ? <span className="block">Durability: {Math.max(0, max - item.damage)} / {max}</span> : null}
      <span data-dim className="block">minecraft:{item.id}</span>
    </>
  );
}

/** The Minecraft-style inventory or Ender Chest of one player, with editing while they are online. */
export function InventoryView({ player, kind, act, refresh, refreshing }: {
  player: PlayerDetail;
  kind: "inventory" | "ender";
  act: PlayerAct;
  refresh: () => void;
  refreshing: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [count, setCount] = useState("");
  const frame = useRef<HTMLDivElement>(null);
  const items = kind === "inventory" ? player.inventory : player.enderChest;
  // The Ender Chest screen also shows what the player carries, as in the game, so items can cross over.
  const bySlot = useMemo(() => new Map([...player.inventory, ...player.enderChest].map((i) => [i.slot, i])), [player.inventory, player.enderChest]);
  const editable = player.online;
  // What the 3D character wears and holds; the main hand is the hotbar slot the player has selected.
  const held = bySlot.get(`container.${player.selectedSlot ?? 0}`)?.id;
  const gear = [bySlot.get("armor.head")?.id, bySlot.get("armor.chest")?.id, bySlot.get("armor.legs")?.id, bySlot.get("armor.feet")?.id, held, bySlot.get("weapon.offhand")?.id]
    .map((id) => id ?? "").join("|");
  const picked = selected ? bySlot.get(selected) : undefined;
  const order = kind === "inventory" ? [...SLOTS.hotbar, ...SLOTS.main] : SLOTS.ender;
  const firstEmpty = order.find((s) => !bySlot.has(s)) ?? null;
  const title = kind === "inventory" ? "Inventory" : "Ender Chest";

  const pick = (slot: string) => {
    const item = bySlot.get(slot);
    if (item) {
      setSelected(selected === slot ? null : slot);
      setCount(String(item.count));
      return;
    }
    if (picked && selected) {
      act.mutate({ action: "item-move", params: { slot: selected, to: slot }, done: `Moved ${itemLabel(picked.id)} to ${slotLabel(slot).toLowerCase()}` });
      setSelected(null);
      return;
    }
    setAdding(slot);
  };
  const cell = (slot: string) => (
    <Slot key={slot} slot={slot} item={bySlot.get(slot)} selected={selected === slot} editable={editable} onPick={pick} />
  );
  const amount = Number(count);
  const most = picked ? maxStack(picked.id) : 64;

  return (
    <section className="panel enter" aria-label={title}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="text-sm font-medium">{title}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {items.length === 0 ? "Empty" : `${items.length} of ${kind === "inventory" ? 41 : 27} slots used`}
            {player.savedAt ? ` · saved by the server ${timeAgo(player.savedAt)}` : ""}
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={refresh} disabled={refreshing}>
            <RefreshCw className={cn(refreshing && "animate-spin")} /> Refresh
          </Button>
          <Button variant="outline" size="sm" disabled={!editable || !firstEmpty} onClick={() => setAdding(firstEmpty)}>
            <Plus /> Add item
          </Button>
          {kind === "inventory" ? (
            <Confirm
              trigger={<Button variant="outline" size="sm" className="text-destructive" disabled={!editable || items.length === 0}><Trash2 /> Clear inventory</Button>}
              title={`Clear ${player.name}'s inventory?`}
              description="Every item they carry and wear is deleted, including armor and the offhand. Their Ender Chest is not touched. This can't be undone."
              confirmLabel="Clear inventory"
              destructive
              onConfirm={() => act.mutate({ action: "clear", done: `Cleared ${player.name}'s inventory` })}
            />
          ) : null}
        </div>
      </header>
      <div className="p-4 sm:p-5">
        {!editable ? (
          <p className="mb-4 rounded-xl border bg-surface px-4 py-3 text-sm text-muted-foreground">
            {player.name} is offline, so this shows what the server last saved. Items can be changed once they are on the server.
          </p>
        ) : null}
        <div ref={frame} className="mc-inventory mx-auto w-full max-w-[528px] p-3 sm:p-4" data-testid={`${kind}-grid`}>
          {kind === "inventory" ? (
            <div className="grid grid-cols-9">
              <div className="col-start-1 row-span-4 row-start-1 grid">{SLOTS.armor.map(cell)}</div>
              <div className="mc-well col-span-3 col-start-2 row-span-4 row-start-1 mx-[5%] grid place-items-center overflow-hidden">
                <ClientOnly fallback={<PlayerBody name={player.name} />}>
                  <Suspense fallback={<PlayerBody name={player.name} />}>
                    <PlayerModel3D name={player.name} gear={gear} />
                  </Suspense>
                </ClientOnly>
              </div>
              <div className="col-start-5 row-start-4 grid">{cell(SLOTS.offhand)}</div>
              <p className="mc-label col-span-4 col-start-6 row-start-1 min-w-0 truncate pl-[6%]">{player.name}</p>
            </div>
          ) : (
            <>
              <p className="mc-label mb-1.5">Ender Chest</p>
              <div className="grid grid-cols-9">{SLOTS.ender.map(cell)}</div>
            </>
          )}
          <p className="mc-label mt-3 mb-1.5">Inventory</p>
          <div className="grid grid-cols-9">{SLOTS.main.map(cell)}</div>
          <div className="mt-[2.5%] grid grid-cols-9">{SLOTS.hotbar.map(cell)}</div>
          <SlotTooltip
            within={frame}
            render={(slot) => {
              const item = bySlot.get(slot);
              return item ? <StackTip item={item} /> : null;
            }}
          />
        </div>

        {editable ? (
          <div className="mx-auto mt-4 w-full max-w-[520px]" aria-live="polite">
            {picked && selected ? (
              <div className="enter-fade rounded-xl border bg-surface p-3">
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
                  <ItemIcon id={picked.id} enchanted={picked.enchanted} className="size-9" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{picked.name ?? itemLabel(picked.id)}</p>
                    <p className="truncate text-xs text-muted-foreground">{slotLabel(selected)} · click an empty slot to move it there</p>
                  </div>
                  <Button variant="ghost" size="icon-sm" aria-label="Deselect item" onClick={() => setSelected(null)}><X /></Button>
                </div>
                <form
                  className="mt-3 flex flex-wrap items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    act.mutate({ action: "item-count", params: { slot: selected, count: amount }, done: `Set ${itemLabel(picked.id)} to ${amount}` });
                    setSelected(null);
                  }}
                >
                  <Input aria-label="New quantity" type="number" min={1} max={most} className="h-8 w-20" value={count} onChange={(e) => setCount(e.target.value)} disabled={!player.capabilities.itemCount} />
                  <Button
                    type="submit" size="sm" variant="outline"
                    disabled={!player.capabilities.itemCount || act.isPending || !Number.isInteger(amount) || amount < 1 || amount > most || amount === picked.count}
                  >
                    Set quantity
                  </Button>
                  <Button
                    type="button" size="sm" variant="outline" className="ml-auto text-destructive" disabled={act.isPending}
                    onClick={() => {
                      act.mutate({ action: "item-remove", params: { slot: selected }, done: `Removed ${itemLabel(picked.id)}` });
                      setSelected(null);
                    }}
                  >
                    <Trash2 /> Remove item
                  </Button>
                </form>
                {!player.capabilities.itemCount ? <p className="mt-2 text-xs text-muted-foreground">Changing a quantity needs Minecraft 1.20.5 or newer. Remove the item and add it again instead.</p> : null}
              </div>
            ) : (
              <p className="text-center text-xs text-muted-foreground">Click an item to move, resize or remove it. Click an empty slot to add one.</p>
            )}
          </div>
        ) : null}
      </div>
      <AddItemDialog
        slot={adding}
        pending={act.isPending}
        version={player.version ?? ""}
        onClose={() => setAdding(null)}
        onAdd={(item, n) => {
          if (adding) act.mutate({ action: "item-set", params: { slot: adding, item, count: n }, done: `Added ${itemLabel(item)}${n > 1 ? ` ×${n}` : ""}` });
          setAdding(null);
        }}
      />
    </section>
  );
}
