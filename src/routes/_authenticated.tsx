import { Navigate, Outlet, createFileRoute } from "@tanstack/react-router";

import { AppShell } from "@/components/app-shell";
import { ErrorBlock, LoadingBlock } from "@/components/common";
import { useStatus } from "@/hooks/use-panel";

export const Route = createFileRoute("/_authenticated")({
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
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
  return (
    <AppShell user={status.data.user}>
      <Outlet />
    </AppShell>
  );
}
