import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Plus, Search, Server as ServerIcon } from "@/components/icons";

import { EmptyState, ErrorBlock, PageHeader, RowsSkeleton } from "@/components/common";
import { ServerTable } from "@/components/server-list";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useServers } from "@/hooks/use-panel";

export const Route = createFileRoute("/_authenticated/servers/")({
  head: () => ({
    meta: [
      { title: "Servers — MinePanel" },
      { name: "description", content: "All Minecraft servers managed by this panel." },
      { property: "og:title", content: "Servers — MinePanel" },
      { property: "og:description", content: "All Minecraft servers managed by this panel." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ServersPage,
});

function ServersPage() {
  const servers = useServers();
  const [filter, setFilter] = useState("");
  const list = (servers.data ?? []).filter((s) => s.name.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div>
      <PageHeader
        title="Servers"
        description="Every Minecraft server across your nodes."
        actions={
          <Button asChild>
            <Link to="/servers/new">
              <Plus /> Create server
            </Link>
          </Button>
        }
      />
      {servers.isPending ? (
        <div className="panel" role="status" aria-label="Loading servers">
          <RowsSkeleton rows={5} />
        </div>
      ) : servers.isError ? (
        <ErrorBlock error={servers.error} onRetry={() => void servers.refetch()} />
      ) : servers.data.length === 0 ? (
        <EmptyState
          icon={ServerIcon}
          title="No servers yet"
          description="Create your first Minecraft server in a few steps."
          action={
            <Button asChild>
              <Link to="/servers/new">
                <Plus /> Create server
              </Link>
            </Button>
          }
        />
      ) : (
        <div className="panel enter">
          <div className="border-b p-3">
            <div className="relative max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Filter servers" placeholder="Filter servers…" className="pl-8" value={filter} onChange={(e) => setFilter(e.target.value)} />
            </div>
          </div>
          {list.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">No servers match "{filter}".</p>
          ) : (
            <ServerTable servers={list} />
          )}
        </div>
      )}
    </div>
  );
}
