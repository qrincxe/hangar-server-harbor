import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AddItemDialog } from "@/components/players/item-picker";
import { itemLabel } from "@/lib/players";

vi.mock("@/lib/api/client", () => ({ LIVE: false }));
afterEach(cleanup);

function mount() {
  const onAdd = vi.fn();
  render(<AddItemDialog slot="container.0" pending={false} onClose={() => {}} onAdd={onAdd} />);
  return onAdd;
}

describe("Item picker", () => {
  it("offers Minecraft's creative categories in the game's order", async () => {
    mount();
    const tabs = await screen.findAllByRole("tab");
    expect(tabs.map((t) => t.getAttribute("aria-label"))).toEqual([
      "Building Blocks", "Colored Blocks", "Natural Blocks", "Functional Blocks", "Redstone Blocks", "Search Items",
      "Tools & Utilities", "Combat", "Food & Drinks", "Ingredients", "Spawn Eggs", "Operator Utilities",
    ]);
    expect(screen.getByRole("tab", { name: "Building Blocks" })).toHaveAttribute("aria-selected", "true");
  });

  it("lists a category's items in the game's order and adds the picked one", async () => {
    const onAdd = mount();
    fireEvent.click(await screen.findByRole("tab", { name: "Combat" }));
    const options = within(screen.getByRole("listbox", { name: "Items" })).getAllByRole("option");
    expect(options.slice(0, 3).map((o) => o.getAttribute("aria-label"))).toEqual(["Wooden Sword", "Stone Sword", "Copper Sword"]);
    // A sword doesn't stack, so two of them in one slot is refused.
    fireEvent.click(screen.getByRole("option", { name: "Diamond Sword" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Quantity" }), { target: { value: "2" } });
    expect(screen.getByRole("button", { name: "Add item" })).toBeDisabled();
    fireEvent.click(screen.getByRole("option", { name: "Arrow", exact: true }));
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    expect(onAdd).toHaveBeenCalledWith("arrow", 2);
  });

  it("searches every item by name and still takes an exact ID", async () => {
    const onAdd = mount();
    fireEvent.click(await screen.findByRole("tab", { name: "Search Items" }));
    const box = screen.getByRole("textbox", { name: "Search items" });
    fireEvent.change(box, { target: { value: "block of diamond" } });
    expect(screen.getAllByRole("option").map((o) => o.getAttribute("aria-label"))).toEqual(["Block of Diamond"]);
    fireEvent.change(box, { target: { value: "some_future_item" } });
    fireEvent.click(screen.getByRole("option", { name: /Use some_future_item/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    expect(onAdd).toHaveBeenCalledWith("some_future_item", 1);
  });

  it("uses the game's own item names", () => {
    expect(itemLabel("diamond_block")).toBe("Block of Diamond");
    expect(itemLabel("minecraft:diamond_sword")).toBe("Diamond Sword");
  });
});
