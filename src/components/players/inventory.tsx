import { useMemo, useState } from "react";

import { Confirm } from "@/components/confirm";
import { Chest, Plus, RefreshCw, Search, Trash2, X } from "@/components/icons";
import { ItemIcon } from "@/components/players/item-icon";
import type { PlayerAct } from "@/components/players/use-player";
import { Tip } from "@/components/tip";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { ItemStack, PlayerDetail } from "@/lib/api/types";
import { ITEM_CATALOG, ITEM_ID, SLOTS, itemLabel, maxDurability, slotLabel } from "@/lib/players";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

const GHOST: Record<string, string> = {
  "armor.head": "leather_helmet", "armor.chest": "leather_chestplate", "armor.legs": "leather_leggings", "armor.feet": "leather_boots", "weapon.offhand": "shield",
};

function describe(item: ItemStack): string {
  const name = item.name ?? itemLabel(item.id);
  return item.count > 1 ? `${name} ×${item.count}` : name;
}

function Slot({ slot, item, selected, moving, editable, onPick }: {
  slot: string;
  item: ItemStack | undefined;
  selected: boolean;
  /** Another item is selected and this empty slot can take it. */
  moving: boolean;
  editable: boolean;
  onPick: (slot: string) => void;
}) {
  const max = item ? maxDurability(item.id) : null;
  const left = item && max && item.damage !== null ? Math.max(0, 1 - item.damage / max) : null;
  const ghost = GHOST[slot];
  const body = (
    <>
      {item ? (
        <ItemIcon id={item.id} enchanted={item.enchanted} className="absolute inset-[14%] size-auto" />
      ) : ghost ? (
        <ItemIcon id={ghost} className="absolute inset-[18%] size-auto opacity-15 grayscale" />
      ) : null}
      {item && item.count > 1 ? <span className="mc-count absolute right-[7%] bottom-[5%] text-[clamp(10px,2.6vw,15px)]">{item.count}</span> : null}
      {left !== null ? (
        <span className="absolute inset-x-[12%] bottom-[9%] h-[5%] min-h-[2px] bg-black">
          <span className="block h-full" style={{ width: `${left * 100}%`, backgroundColor: `hsl(${Math.round(left * 120)} 85% 48%)` }} />
        </span>
      ) : null}
    </>
  );
  const label = `${slotLabel(slot)}: ${item ? describe(item) : "empty"}`;
  if (!editable && !item) return <div className="mc-slot" role="img" aria-label={label}>{body}</div>;
  const cell = (
    <button
      type="button"
      className="mc-slot cursor-pointer disabled:cursor-default"
      data-selected={selected}
      data-target={moving && !item}
      data-slot-name={slot}
      aria-label={label}
      aria-pressed={item ? selected : undefined}
      disabled={!editable}
      onClick={() => onPick(slot)}
    >
      {body}
    </button>
  );
  if (!item) return cell;
  return (
    <Tip
      label={
        <span className="block text-left">
          <span className="block font-medium">{item.name ?? itemLabel(item.id)}</span>
          {item.name ? <span className="block opacity-70">{itemLabel(item.id)}</span> : null}
          <span className="block font-mono text-[11px] opacity-70">minecraft:{item.id}</span>
          {item.count > 1 ? <span className="block opacity-80">Quantity: {item.count}</span> : null}
          {max && item.damage !== null ? <span className="block opacity-80">Durability: {Math.max(0, max - item.damage)} / {max}</span> : null}
          {item.enchanted ? <span className="block opacity-80">Enchanted</span> : null}
        </span>
      }
    >
      {cell}
    </Tip>
  );
}

function AddItemDialog({ slot, pending, onClose, onAdd }: { slot: string | null; pending: boolean; onClose: () => void; onAdd: (item: string, count: number) => void }) {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState("");
  const [count, setCount] = useState("1");
  const typed = text.trim().toLowerCase().replace(/\s+/g, "_");
  const matches = useMemo(() => ITEM_CATALOG.filter((id) => id.includes(typed.replace(/^minecraft:/, ""))).slice(0, 48), [typed]);
  const custom = typed && ITEM_ID.test(typed) && !ITEM_CATALOG.includes(typed.replace(/^minecraft:/, "")) ? typed : "";
  const amount = Number(count);
  const valid = picked !== "" && Number.isInteger(amount) && amount >= 1 && amount <= 99;
  return (
    <Dialog
      open={slot !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
          setText("");
          setPicked("");
          setCount("1");
        }
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add an item</DialogTitle>
          <DialogDescription>{slot ? `Goes into ${slotLabel(slot).toLowerCase()}.` : ""} Pick from the list, or type any Minecraft item ID.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search items" placeholder="Search items, e.g. diamond sword" className="pl-9" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        </div>
        <div className="mc-inventory grid max-h-56 grid-cols-6 gap-1 overflow-y-auto p-2 sm:grid-cols-8" role="listbox" aria-label="Items">
          {custom ? (
            <button type="button" role="option" aria-selected={picked === custom} data-selected={picked === custom} onClick={() => setPicked(custom)} className="mc-slot col-span-full flex aspect-auto! cursor-pointer items-center gap-2 px-2 py-1.5 text-left text-xs">
              <ItemIcon id={custom} className="size-6" /> Use <span className="font-mono">{custom}</span>
            </button>
          ) : null}
          {matches.map((id) => (
            <Tip key={id} label={itemLabel(id)}>
              <button type="button" role="option" aria-label={itemLabel(id)} aria-selected={picked === id} data-selected={picked === id} onClick={() => setPicked(id)} className="mc-slot cursor-pointer">
                <ItemIcon id={id} className="absolute inset-[14%] size-auto" />
              </button>
            </Tip>
          ))}
          {matches.length === 0 && !custom ? <p className="col-span-full px-2 py-6 text-center text-xs text-muted-foreground">No item matches. Type its exact ID, such as trial_key.</p> : null}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
          <p className="min-w-0 truncate text-sm">{picked ? <>Selected: <span className="font-medium">{itemLabel(picked)}</span></> : <span className="text-muted-foreground">Nothing selected yet</span>}</p>
          <label className="flex items-center gap-2 text-sm">
            Quantity
            <Input aria-label="Quantity" type="number" min={1} max={99} className="h-9 w-20" value={count} onChange={(e) => setCount(e.target.value)} />
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!valid || pending} onClick={() => onAdd(picked, amount)}><Plus /> Add item</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
  const items = kind === "inventory" ? player.inventory : player.enderChest;
  const bySlot = useMemo(() => new Map(items.map((i) => [i.slot, i])), [items]);
  const editable = player.online;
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
    <Slot key={slot} slot={slot} item={bySlot.get(slot)} selected={selected === slot} moving={Boolean(picked)} editable={editable} onPick={pick} />
  );
  const amount = Number(count);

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
        <div className="mc-inventory mx-auto w-full max-w-[520px] p-2.5 sm:p-3.5" data-testid={`${kind}-grid`}>
          {kind === "inventory" ? (
            <>
              <p className="mb-1.5 font-pixel text-xs text-foreground/70">Armor and offhand</p>
              <div className="mb-3 grid grid-cols-9 gap-1">
                {SLOTS.armor.map(cell)}
                <div className="col-start-6 grid">{cell(SLOTS.offhand)}</div>
              </div>
              <p className="mb-1.5 font-pixel text-xs text-foreground/70">Inventory</p>
              <div className="grid grid-cols-9 gap-1">{SLOTS.main.map(cell)}</div>
              <p className="mt-3 mb-1.5 font-pixel text-xs text-foreground/70">Hotbar</p>
              <div className="grid grid-cols-9 gap-1">{SLOTS.hotbar.map(cell)}</div>
            </>
          ) : (
            <>
              <p className="mb-1.5 flex items-center gap-1.5 font-pixel text-xs text-foreground/70"><Chest className="size-3.5" /> Ender Chest</p>
              <div className="grid grid-cols-9 gap-1">{SLOTS.ender.map(cell)}</div>
            </>
          )}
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
                  <Input aria-label="New quantity" type="number" min={1} max={99} className="h-8 w-20" value={count} onChange={(e) => setCount(e.target.value)} disabled={!player.capabilities.itemCount} />
                  <Button
                    type="submit" size="sm" variant="outline"
                    disabled={!player.capabilities.itemCount || act.isPending || !Number.isInteger(amount) || amount < 1 || amount > 99 || amount === picked.count}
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
        onClose={() => setAdding(null)}
        onAdd={(item, n) => {
          if (adding) act.mutate({ action: "item-set", params: { slot: adding, item, count: n }, done: `Added ${itemLabel(item)}${n > 1 ? ` ×${n}` : ""}` });
          setAdding(null);
        }}
      />
    </section>
  );
}
