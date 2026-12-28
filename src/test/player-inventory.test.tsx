import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InventoryView } from "@/components/players/inventory";
import type { PlayerAct } from "@/components/players/use-player";
import type { PlayerDetail } from "@/lib/api/types";

vi.mock("@/lib/api/client", () => ({ LIVE: false }));
afterEach(cleanup);

const player = (online: boolean): PlayerDetail => ({
  uuid: "u", name: "Ayla", online, health: 20, maxHealth: 20, gamemode: "survival", dimension: "minecraft:overworld", playtime: 0,
  firstJoined: null, lastSeen: null, ping: null, hunger: 20, xpLevel: 0, xpTotal: 0, xpProgress: 0, pos: null, savedAt: null,
  inventory: [
    { slot: "container.0", id: "diamond_sword", count: 1, damage: 100, name: null, enchanted: false },
    { slot: "container.9", id: "cobblestone", count: 64, damage: null, name: null, enchanted: false },
  ],
  enderChest: [], effects: [], stats: null, frozen: false, god: false, fly: false,
  capabilities: { flight: false, health: true, itemCount: true, itemMove: true },
});

function mount(online = true) {
  const mutate = vi.fn();
  render(<InventoryView player={player(online)} kind="inventory" act={{ mutate, isPending: false } as unknown as PlayerAct} refresh={() => {}} refreshing={false} />);
  return mutate;
}

describe("Inventory viewer", () => {
  it("shows every slot of a Minecraft inventory with names and quantities", () => {
    mount();
    const grid = screen.getByTestId("inventory-grid");
    expect(within(grid).getAllByRole("button")).toHaveLength(41);
    expect(within(grid).getByRole("button", { name: "Hotbar slot 1: Diamond Sword" })).toBeInTheDocument();
    expect(within(grid).getByRole("button", { name: "Inventory slot 1: Cobblestone ×64" })).toHaveTextContent("64");
    expect(within(grid).getByRole("button", { name: "Offhand: empty" })).toBeInTheDocument();
  });

  it("moves the selected item to the empty slot that is clicked", () => {
    const mutate = mount();
    fireEvent.click(screen.getByRole("button", { name: "Hotbar slot 1: Diamond Sword" }));
    fireEvent.click(screen.getByRole("button", { name: "Hotbar slot 3: empty" }));
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ action: "item-move", params: { slot: "container.0", to: "container.2" } }));
  });

  it("changes a quantity and removes an item", () => {
    const mutate = mount();
    fireEvent.click(screen.getByRole("button", { name: "Inventory slot 1: Cobblestone ×64" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "New quantity" }), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Set quantity" }));
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ action: "item-count", params: { slot: "container.9", count: 12 } }));
    fireEvent.click(screen.getByRole("button", { name: "Inventory slot 1: Cobblestone ×64" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove item" }));
    expect(mutate).toHaveBeenLastCalledWith(expect.objectContaining({ action: "item-remove", params: { slot: "container.9" } }));
  });

  it("shows the carried items under the Ender Chest and moves an item into the chest", () => {
    const mutate = vi.fn();
    render(<InventoryView player={player(true)} kind="ender" act={{ mutate, isPending: false } as unknown as PlayerAct} refresh={() => {}} refreshing={false} />);
    expect(within(screen.getByTestId("ender-grid")).getAllByRole("button")).toHaveLength(63);
    fireEvent.click(screen.getByRole("button", { name: "Hotbar slot 1: Diamond Sword" }));
    fireEvent.click(screen.getByRole("button", { name: "Ender Chest slot 1: empty" }));
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ action: "item-move", params: { slot: "container.0", to: "enderchest.0" } }));
  });

  it("asks before clearing the inventory", () => {
    const mutate = mount();
    fireEvent.click(screen.getByRole("button", { name: "Clear inventory" }));
    expect(mutate).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Clear inventory" }));
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ action: "clear" }));
  });

  it("is view-only while the player is offline", () => {
    const mutate = mount(false);
    expect(screen.getByText(/Ayla is offline/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add item" })).toBeDisabled();
    const sword = screen.getByRole("button", { name: "Hotbar slot 1: Diamond Sword" });
    expect(sword).toBeDisabled();
    fireEvent.click(sword);
    expect(mutate).not.toHaveBeenCalled();
  });
});
