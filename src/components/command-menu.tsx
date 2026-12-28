import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { SolarIcon } from "@/components/icons";
import { Compass, Plus, Server as ServerIcon } from "@/components/icons";

import { StatusBadge } from "@/components/common";
import { useTour } from "@/components/tour";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useServers } from "@/hooks/use-panel";

export interface CommandPage {
  to: "/dashboard" | "/servers" | "/players" | "/nodes" | "/users" | "/activity" | "/guide" | "/settings";
  label: string;
  icon: SolarIcon;
}

export function CommandMenu({
  open,
  onOpenChange,
  pages,
  canCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pages: CommandPage[];
  canCreate: boolean;
}) {
  const navigate = useNavigate();
  const servers = useServers();
  const tour = useTour();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  const run = (action: () => void) => {
    onOpenChange(false);
    action();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[22%] translate-y-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogTitle className="sr-only">Search</DialogTitle>
        <DialogDescription className="sr-only">Search pages and servers</DialogDescription>
        <Command className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:gap-3 [&_[cmdk-item]]:px-3 [&_[cmdk-item]]:py-2.5">
          <CommandInput placeholder="Search pages and servers…" />
          <CommandList className="max-h-[360px]">
            <CommandEmpty>Nothing matches that.</CommandEmpty>
            {servers.data && servers.data.length > 0 ? (
              <CommandGroup heading="Servers">
                {servers.data.map((s) => (
                  <CommandItem
                    key={s.id}
                    value={`server ${s.name} ${s.address}`}
                    onSelect={() => run(() => void navigate({ to: "/servers/$serverId", params: { serverId: s.id } }))}
                  >
                    <ServerIcon className="text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    <StatusBadge status={s.status} />
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
            <CommandGroup heading="Pages">
              {pages.map((p) => (
                <CommandItem key={p.to} value={`page ${p.label}`} onSelect={() => run(() => void navigate({ to: p.to }))}>
                  <p.icon className="text-muted-foreground" />
                  {p.label}
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading="Actions">
              {canCreate ? (
                <CommandItem value="action create server new" onSelect={() => run(() => void navigate({ to: "/servers/new" }))}>
                  <Plus className="text-muted-foreground" />
                  Create a server
                </CommandItem>
              ) : null}
              <CommandItem value="action take the tour help" onSelect={() => run(tour.start)}>
                <Compass className="text-muted-foreground" />
                Take the tour
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
