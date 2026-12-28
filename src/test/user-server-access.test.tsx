import { useState, type ComponentType } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { UserServerAccess } from "@/components/user-server-access";
import { Route } from "@/routes/_authenticated/users";
import { api } from "@/lib/api/client";
import type { ServerAccess } from "@/lib/api/types";

vi.mock("@/hooks/use-panel", () => ({
  useServers: () => ({ data: [{ id: "one", name: "Survival" }, { id: "two", name: "Creative" }], isPending: false, isError: false }),
  useStatus: () => ({ data: { user: { id: "admin" } } }),
}));
vi.mock("@/lib/api/client", () => ({ api: { get: vi.fn(), post: vi.fn() }, errorMessage: (e: Error) => e.message }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

function Selection() {
  const [access, setAccess] = useState<ServerAccess[]>([]);
  return <><UserServerAccess access={access} onChange={setAccess} /><output data-testid="access">{JSON.stringify(access)}</output></>;
}

describe("User server selection", () => {
  it("grants only chosen servers and removes access when deselected", () => {
    render(<Selection />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Access to Survival" }));
    expect(screen.getByTestId("access")).toHaveTextContent('[{"serverId":"one","permissions":["console"]}]');
    fireEvent.click(screen.getByRole("checkbox", { name: "Survival: Start / stop" }));
    expect(screen.getByTestId("access")).toHaveTextContent('[{"serverId":"one","permissions":["console","power"]}]');
    fireEvent.click(screen.getByRole("checkbox", { name: "Access to Survival" }));
    expect(screen.getByTestId("access")).toHaveTextContent("[]");
  });

  it("submits selected permissions during creation and clears them for a fresh form", async () => {
    vi.mocked(api.get).mockResolvedValue([]);
    vi.mocked(api.post).mockResolvedValue({});
    const UsersPage = Route.options.component as ComponentType;
    render(<QueryClientProvider client={new QueryClient()}><UsersPage /></QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Add user" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Username"), { target: { value: "testuser" } });
    fireEvent.change(dialog.getByLabelText("Email"), { target: { value: "test@example.com" } });
    fireEvent.change(dialog.getByLabelText("Password"), { target: { value: "test-password-only" } });
    fireEvent.click(dialog.getByRole("checkbox", { name: "Access to Creative" }));
    fireEvent.click(dialog.getByRole("button", { name: "Add user" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/users", { username: "testuser", email: "test@example.com", password: "test-password-only", role: "user", access: [{ serverId: "two", permissions: ["console"] }] }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Add user" }));
    expect(screen.getByRole("checkbox", { name: "Access to Creative" })).not.toBeChecked();
    expect(screen.getByLabelText("Username")).toHaveValue("");
  });
});