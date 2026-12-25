import { Navigate, createFileRoute } from "@tanstack/react-router";

import { ErrorBlock, LoadingBlock } from "@/components/common";
import { useStatus } from "@/hooks/use-panel";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "MinePanel — Minecraft server management" },
      { name: "description", content: "Create and manage Minecraft servers on your own VPS from one clean dashboard." },
      { property: "og:title", content: "MinePanel — Minecraft server management" },
      { property: "og:description", content: "Create and manage Minecraft servers on your own VPS from one clean dashboard." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const status = useStatus();
  if (status.isPending) return <div className="min-h-screen"><LoadingBlock label="Connecting to your panel…" /></div>;
  if (status.isError)
    return (
      <div className="mx-auto max-w-md px-4 py-24">
        <ErrorBlock error={status.error} onRetry={() => void status.refetch()} />
      </div>
    );
  if (status.data.setupRequired) return <Navigate to="/setup" />;
  if (!status.data.user) return <Navigate to="/login" />;
  return <Navigate to="/dashboard" />;
}
