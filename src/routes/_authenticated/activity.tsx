import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ScrollText } from "@/components/icons";

import { EmptyState, ErrorBlock, LoadingBlock, PageHeader } from "@/components/common";
import { api } from "@/lib/api/client";
import type { AuditEntry } from "@/lib/api/types";
import { formatDateTime } from "@/lib/format";
import { ACTION_LABELS } from "./dashboard";

export const Route = createFileRoute("/_authenticated/activity")({
  head: () => ({
    meta: [
      { title: "Activity — MinePanel" },
      { name: "description", content: "Audit log of everything done through this panel." },
      { property: "og:title", content: "Activity — MinePanel" },
      { property: "og:description", content: "Audit log of everything done through this panel." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ActivityPage,
});

function ActivityPage() {
  const audit = useQuery({ queryKey: ["audit"], queryFn: () => api.get<AuditEntry[]>("/audit"), refetchInterval: 15000 });
  return (
    <div>
      <PageHeader title="Activity" description="A record of important actions: who did what, and when." />
      {audit.isPending ? (
        <LoadingBlock />
      ) : audit.isError ? (
        <ErrorBlock error={audit.error} onRetry={() => void audit.refetch()} />
      ) : audit.data.length === 0 ? (
        <EmptyState icon={ScrollText} title="No activity yet" />
      ) : (
        <div className="panel overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-5 py-2.5 font-medium">When</th>
                <th className="px-3 py-2.5 font-medium">Who</th>
                <th className="px-3 py-2.5 font-medium">What</th>
                <th className="px-5 py-2.5 font-medium">Details</th>
              </tr>
            </thead>
            <tbody>
              {audit.data.map((a) => (
                <tr key={a.id} className="border-b last:border-0">
                  <td className="px-5 py-2.5 whitespace-nowrap text-muted-foreground">{formatDateTime(a.at)}</td>
                  <td className="px-3 py-2.5 font-medium">{a.username}</td>
                  <td className="px-3 py-2.5">
                    {ACTION_LABELS[a.action] ?? a.action} {a.target}
                  </td>
                  <td className="px-5 py-2.5 text-muted-foreground">{a.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
