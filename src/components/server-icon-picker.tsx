import { useRef, useState } from "react";
import { toast } from "sonner";
import { Upload, Loader2, X } from "@/components/icons";
import { BlockIcon } from "@/components/pixel-art";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/api/client";
import { prepareServerIcon } from "@/lib/server-icon";

export type SelectedIcon = { file: File; preview: string };

export function ServerIconPicker({ value, onChange, software, disabled = false, savedPreview }: {
  value: SelectedIcon | null;
  onChange: (icon: SelectedIcon | null) => void;
  software: string;
  disabled?: boolean;
  savedPreview?: string | undefined;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-xl border bg-surface p-4">
      {value || savedPreview ? <img src={value?.preview ?? savedPreview} alt={value ? "Selected server icon" : "Saved server icon"} width={64} height={64} className="pixel-tile size-16 shrink-0 [image-rendering:pixelated]" /> : <BlockIcon software={software} className="size-16" />}
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-medium">Server icon <span className="font-normal text-muted-foreground">· optional</span></p>
        <p className="text-xs text-muted-foreground">PNG, JPG or WebP, up to 5 MB. Center-cropped and converted to Minecraft’s 64 × 64 PNG.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={disabled || busy} onClick={() => input.current?.click()}>
            {busy ? <Loader2 className="animate-spin" /> : <Upload />} {value || savedPreview ? "Change icon" : "Choose icon"}
          </Button>
          {value ? <Button type="button" variant="ghost" size="sm" disabled={disabled || busy} onClick={() => onChange(null)}><X /> Clear selection</Button> : null}
        </div>
      </div>
      <input ref={input} aria-label="Upload server icon" type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={disabled || busy} onChange={async (e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        setBusy(true);
        try { onChange(await prepareServerIcon(file)); }
        catch (error) { toast.error(errorMessage(error)); }
        finally { setBusy(false); }
      }} />
    </div>
  );
}