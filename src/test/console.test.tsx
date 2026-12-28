import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConsoleTab } from "@/components/server-tabs/console";
import type { Server } from "@/lib/api/types";

const stream = vi.hoisted(() => ({ send: vi.fn(), close: vi.fn(), callbacks: null as null | { line: (l: string) => void; state: (s: "open" | "closed" | "connecting") => void } }));
vi.mock("@/lib/api/client", () => ({ LIVE: false, openConsole: vi.fn((_id, callbacks) => { stream.callbacks = callbacks; return { send: stream.send, close: stream.close }; }) }));
vi.mock("@/hooks/use-panel", () => ({ can: (s: Server, permission: string) => s.permissions.includes(permission as never) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const server = { id: "s1", name: "Survival", software: "paper", version: "1.21.4", status: "running", permissions: ["console"] } as Server;

function mount(s = server) {
  render(<ConsoleTab server={s} />);
  act(() => stream.callbacks?.state("open"));
}

describe("Console controls", () => {
  it("streams logs, sends trimmed commands, and recalls command history", () => {
    mount();
    act(() => stream.callbacks?.line("[Server thread/INFO]: Done (1s)!"));
    expect(screen.getByRole("log")).toHaveTextContent("Done (1s)!");
    const input = screen.getByRole("textbox", { name: "Console command" });
    fireEvent.change(input, { target: { value: " say Hello " } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(stream.send).toHaveBeenCalledWith("say Hello");
    expect(input).toHaveValue("");
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input).toHaveValue("say Hello");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByRole("log")).not.toHaveTextContent("Done (1s)!");
    expect(stream.close).not.toHaveBeenCalled();
    const follow = screen.getByRole("button", { name: "Auto-scroll" });
    fireEvent.click(follow);
    expect(follow).toHaveAttribute("aria-pressed", "false");
  });
  it.each([
    { ...server, status: "stopped" },
    { ...server, permissions: [] },
  ])("does not enable commands for a stopped server or missing permission", (s) => {
    mount(s as Server);
    expect(screen.getByRole("textbox", { name: "Console command" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });
  it("disables sending when the stream disconnects", () => {
    mount();
    act(() => stream.callbacks?.state("closed"));
    expect(screen.getByRole("textbox", { name: "Console command" })).toBeDisabled();
  });
});
