import { useEffect, useMemo, useRef, useState } from "react";

import { Plus } from "@/components/icons";
import { ItemIcon } from "@/components/players/item-icon";
import { itemInVersion, maxStack } from "@/lib/item-textures";
import { SlotTooltip } from "@/components/players/slot-tooltip";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ITEM_ID, itemLabel, slotLabel } from "@/lib/players";
import { cn } from "@/lib/utils";

// The game's creative menu: its own categories, in its own order, read from Minecraft itself
// (tools/creative-tabs). Loaded only when the picker opens.
type Creative = typeof import("@/lib/creative-tabs.json");
const SEARCH = "search";

function useCreative(open: boolean): Creative | null {
  const [data, setData] = useState<Creative | null>(null);
  useEffect(() => {
    if (!open || data) return;
    let live = true;
    void import("@/lib/creative-tabs.json").then((m) => {
      if (live) setData(m.default);
    });
    return () => {
      live = false;
    };
  }, [open, data]);
  return data;
}

export function AddItemDialog({ slot, pending, version = "", onClose, onAdd }: { slot: string | null; pending: boolean; version?: string; onClose: () => void; onAdd: (item: string, count: number) => void }) {
  const all = useCreative(slot !== null);
  // Only what the server's Minecraft version has; an unknown version shows everything.
  const data = useMemo(() => (all ? { ...all, tabs: all.tabs.map((t) => ({ ...t, items: t.items.filter((id) => itemInVersion(id, version)) })) } : null), [all, version]);
  const [tab, setTab] = useState("building_blocks");
  const [text, setText] = useState("");
  const [picked, setPicked] = useState("");
  const [count, setCount] = useState("1");
  const frame = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);

  // The search tab lists every item once, in category order, as the game does.
  const everything = useMemo(() => (data ? [...new Set(data.tabs.flatMap((t) => t.items))] : []), [data]);
  const typed = text.trim().toLowerCase();
  const asId = typed.replace(/\s+/g, "_").replace(/^minecraft:/, "");
  const items = useMemo(() => {
    if (!data) return [];
    if (tab !== SEARCH) return data.tabs.find((t) => t.key === tab)?.items ?? [];
    if (!typed) return everything;
    return everything.filter((id) => id.includes(asId) || itemLabel(id).toLowerCase().includes(typed));
  }, [data, tab, typed, asId, everything]);
  // An exact ID is offered only when nothing in the game's list matches what was typed.
  const custom = tab === SEARCH && asId && items.length === 0 && ITEM_ID.test(typed.replace(/\s+/g, "_")) ? typed.replace(/\s+/g, "_") : "";
  const amount = Number(count);
  const most = picked ? maxStack(picked) : 64;
  const valid = picked !== "" && Number.isInteger(amount) && amount >= 1 && amount <= most;
  const title = tab === SEARCH ? (data?.search.name ?? "Search Items") : (data?.tabs.find((t) => t.key === tab)?.name ?? "");

  const open = (key: string) => {
    setTab(key);
    if (grid.current) grid.current.scrollTop = 0;
  };
  const tabButton = (t: { key: string; name: string; icon: string }, row: "top" | "bottom", className?: string) => (
    <button
      key={t.key} type="button" role="tab" aria-label={t.name} aria-selected={tab === t.key} data-row={row} data-tip={`tab:${t.name}`}
      className={cn("mc-tab", className)} onClick={() => open(t.key)}
    >
      <ItemIcon id={t.icon} className="size-6 sm:size-7" />
    </button>
  );
  const row = (name: "top" | "bottom") => {
    const tabs = data?.tabs.filter((t) => t.row === name) ?? [];
    // Five categories on the left; Search (top) and Operator Utilities (bottom) sit at the right edge.
    const left = tabs.filter((t) => t.key !== "op_blocks");
    const right = name === "top" ? (data ? { key: SEARCH, ...data.search } : null) : (tabs.find((t) => t.key === "op_blocks") ?? null);
    return (
      <div className={cn("grid grid-cols-7 px-1", name === "top" ? "items-end" : "items-start")}>
        {left.map((t) => tabButton(t, name))}
        {right ? tabButton(right, name, "col-start-7") : null}
      </div>
    );
  };

  return (
    <Dialog
      open={slot !== null}
      onOpenChange={(next) => {
        if (!next) {
          onClose();
          setText("");
          setPicked("");
          setCount("1");
        }
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Add an item</DialogTitle>
          <DialogDescription>
            {slot ? `Goes into ${slotLabel(slot).toLowerCase()}.` : ""} Pick from the game's own categories, or search for any item.
          </DialogDescription>
        </DialogHeader>

        <div ref={frame} className="mx-auto w-full max-w-[480px]">
          <div role="tablist" aria-label="Item categories">{row("top")}</div>
          <div className="mc-inventory p-3 sm:p-3.5" role="tabpanel" aria-label={title}>
            <div className="mb-2 flex h-7 items-center justify-between gap-3">
              <p className="mc-label min-w-0 truncate">{title}</p>
              {tab === SEARCH ? (
                <input
                  aria-label="Search items" placeholder="Search…" className="mc-field h-7 w-40" autoFocus
                  value={text} onChange={(e) => setText(e.target.value)}
                />
              ) : null}
            </div>
            <div ref={grid} role="listbox" aria-label="Items" className="mc-scroll grid aspect-[9/5] grid-cols-9 content-start overflow-y-auto" data-testid="item-grid">
              {!data ? Array.from({ length: 45 }, (_, i) => <div key={i} className="mc-slot" />) : null}
              {custom ? (
                <button
                  type="button" role="option" aria-selected={picked === custom} data-selected={picked === custom} onClick={() => setPicked(custom)}
                  className="mc-slot col-span-full flex aspect-auto! cursor-pointer items-center gap-2 px-2 py-1.5 text-left"
                >
                  <ItemIcon id={custom} className="size-6" />
                  <span className="mc-label relative truncate">Use {custom}</span>
                </button>
              ) : null}
              {items.map((id) => (
                <button
                  key={id} type="button" role="option" aria-label={itemLabel(id)} aria-selected={picked === id} data-selected={picked === id} data-tip={id}
                  className="mc-slot cursor-pointer" onClick={() => setPicked(id)}
                >
                  <ItemIcon id={id} className="absolute inset-[12%] size-auto" />
                </button>
              ))}
              {data && items.length === 0 && !custom ? (
                <p className="mc-label col-span-full px-2 py-8 text-center">No item matches. Type its exact ID, such as trial_key.</p>
              ) : null}
            </div>
          </div>
          <div aria-hidden={!data}>{row("bottom")}</div>
          <SlotTooltip
            within={frame}
            render={(key) => (key.startsWith("tab:") ? key.slice(4) : <><span className="block">{itemLabel(key)}</span><span data-dim className="block">minecraft:{key}</span></>)}
          />
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <p className="flex min-w-0 items-center gap-2 text-sm">
            {picked ? (
              <>
                <ItemIcon id={picked} className="size-7" />
                <span className="min-w-0 truncate">Selected: <span className="font-medium">{itemLabel(picked)}</span></span>
              </>
            ) : (
              <span className="text-muted-foreground">Nothing selected yet</span>
            )}
          </p>
          <label className="flex items-center gap-2 text-sm">
            Quantity
            <Input aria-label="Quantity" type="number" min={1} max={most} className="h-9 w-20" value={count} onChange={(e) => setCount(e.target.value)} />
          </label>
        </div>
        {data ? (
          <p className="text-xs text-muted-foreground">
            Categories and items as in Minecraft {data.version}. An item your server's version doesn't have is refused by the server.
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!valid || pending} onClick={() => onAdd(picked, amount)}><Plus /> Add item</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
