import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ErrorBlock, LoadingBlock } from "@/components/common";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api/client";

export function FileImagePreview({ serverId, path }: { serverId: string; path: string }) {
  const [zoom, setZoom] = useState<number | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const image = useQuery({ queryKey: ["file-image", serverId, path], queryFn: () => api.previewImage(`/servers/${serverId}/files/download?path=${encodeURIComponent(path)}`), retry: false, gcTime: 0, staleTime: 0 });
  if (image.isPending) return <LoadingBlock label="Loading image…" />;
  if (image.isError) return <ErrorBlock error={image.error} onRetry={() => void image.refetch()} />;
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{size ? `${size.width} × ${size.height} pixels` : "Image preview"}</p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setZoom(null)}>Fit</Button>
          <Button variant="outline" size="sm" onClick={() => setZoom(100)}>100%</Button>
          <Button variant="outline" size="icon-sm" aria-label="Zoom out" disabled={zoom !== null && zoom <= 25} onClick={() => setZoom((prev) => Math.max(25, (prev ?? 100) - 25))}>−</Button>
          <span className="w-10 text-center text-xs tabular-nums">{zoom === null ? "Fit" : `${zoom}%`}</span>
          <Button variant="outline" size="icon-sm" aria-label="Zoom in" disabled={zoom !== null && zoom >= 400} onClick={() => setZoom((prev) => Math.min(400, (prev ?? 100) + 25))}>+</Button>
        </div>
      </div>
      <div className="grid h-[55dvh] min-h-48 overflow-auto rounded-lg border bg-background p-4">
        {failed ? <p role="alert" className="self-center text-center text-sm text-muted-foreground">This file couldn't be displayed as an image. Download it instead.</p> : (
          <img src={image.data} alt={path} className="m-auto object-contain" style={zoom === null ? { maxWidth: "100%", maxHeight: "50dvh" } : { width: size ? size.width * zoom / 100 : undefined, maxWidth: "none" }} onLoad={(e) => setSize({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })} onError={() => setFailed(true)} />
        )}
      </div>
    </div>
  );
}