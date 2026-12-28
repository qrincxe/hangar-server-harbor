import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, Eraser, SendHorizontal, Terminal } from "@/components/icons";
import { BlockIcon } from "@/components/pixel-art";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { can } from "@/hooks/use-panel";
import { openConsole, type ConsoleHandle, type ConsoleState } from "@/lib/api/client";
import type { Server } from "@/lib/api/types";
import { cn } from "@/lib/utils";

function tone(line: string): string {
  if (line.startsWith(">")) return "text-primary";
  if (line.startsWith("[MinePanel]")) return "text-info";
  if (/\b(ERROR|SEVERE|FATAL)\b|Exception/.test(line)) return "text-destructive";
  if (/\bWARN(ING)?\b/.test(line)) return "text-warning";
  if (/Done \(|joined the game/.test(line)) return "text-success";
  return "text-foreground/85";
}

const STATE_LABEL: Record<ConsoleState, string> = {
  connecting: "Connecting",
  open: "Connected",
  closed: "Disconnected",
};

export function ConsoleTab({ server }: { server: Server }) {
  const [lines, setLines] = useState<string[]>([]);
  const [state, setState] = useState<ConsoleState>("connecting");
  const [command, setCommand] = useState("");
  const [follow, setFollow] = useState(true);
  const history = useRef<string[]>([]);
  const cursor = useRef(-1);
  const handle = useRef<ConsoleHandle | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLines([]);
    const h = openConsole(server.id, {
      line: (l) => setLines((prev) => (prev.length >= 1500 ? [...prev.slice(-1200), l] : [...prev, l])),
      state: setState,
    });
    handle.current = h;
    return () => h.close();
  }, [server.id]);

  useEffect(() => {
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines, follow]);

  const submit = () => {
    const c = command.trim();
    if (!c) return;
    handle.current?.send(c);
    history.current = [c, ...history.current.filter((h) => h !== c)].slice(0, 50);
    cursor.current = -1;
    setCommand("");
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const next = cursor.current + (e.key === "ArrowUp" ? 1 : -1);
    cursor.current = Math.max(-1, Math.min(history.current.length - 1, next));
    setCommand(cursor.current === -1 ? "" : (history.current[cursor.current] ?? ""));
  };

  const writable = can(server, "console") && state === "open" && server.status === "running";

  return (
    <div className="panel console-shell overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-4 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border bg-surface"><BlockIcon software="vanilla" className="size-6" /></span>
          <div className="min-w-0">
            <h2 className="font-pixel text-xl leading-none">Server console</h2>
            <p className="mt-1.5 truncate text-xs text-muted-foreground">{server.name} · {server.software} {server.version}</p>
          </div>
        </div>
        <span role="status" className={cn("flex shrink-0 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs", state === "open" ? "border-success/20 bg-success/10 text-success" : state === "connecting" ? "border-warning/20 bg-warning/10 text-warning" : "border-destructive/20 bg-destructive/10 text-destructive")}>
          <span className={cn("size-1.5", state === "open" ? "bg-success" : state === "connecting" ? "bg-warning" : "bg-destructive")} />
          {STATE_LABEL[state]}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-surface px-3 py-2 sm:px-5">
        <span className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground"><Terminal className="size-3.5" /> OUTPUT <span className="text-muted-foreground/50">/</span> {lines.length} lines</span>
        <div className="flex items-center gap-1">
          <Button tip={follow ? "Stop following new lines" : "Follow new lines as they arrive"} variant={follow ? "secondary" : "ghost"} size="sm" onClick={() => setFollow((f) => !f)} aria-pressed={follow}>
            <ArrowDownToLine /> Auto-scroll
          </Button>
          <Button tip="Clears this view only; the server keeps its log" variant="ghost" size="sm" onClick={() => setLines([])}>
            <Eraser /> Clear
          </Button>
        </div>
      </div>
      <div
        ref={box}
        role="log"
        aria-label="Server console"
        tabIndex={0}
        className="console-output h-[52vh] min-h-72 overflow-y-auto py-4 font-mono text-[12px] leading-6 outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring sm:text-[13px]"
      >
        {lines.length === 0 ? <div className="flex min-h-60 flex-col items-center justify-center gap-3 px-5 text-center text-muted-foreground"><Terminal className="size-7 text-primary/70" /><p>Waiting for output…</p><p className="max-w-64 font-sans text-xs">Server messages will appear here as they arrive.</p></div> : null}
        {lines.map((line, i) => (
          <div key={i} className="console-line grid grid-cols-[2.75rem_minmax(0,1fr)] gap-3 px-3 sm:px-5">
            <span aria-hidden="true" className="select-none border-r pr-3 text-right text-[11px] text-muted-foreground/40">{i + 1}</span>
            <span className={cn("min-w-0 break-words whitespace-pre-wrap", tone(line))}>{line}</span>
          </div>
        ))}
      </div>
      <form
        className="flex items-center gap-2 border-t bg-surface p-3 sm:px-5"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 font-mono text-sm text-primary">&gt;_</span>
        <Input
          aria-label="Console command"
          className="border-0 bg-transparent font-mono shadow-none focus-visible:ring-0"
          placeholder={writable ? "Type a command, e.g. say Hello" : "Start the server to send commands"}
          disabled={!writable}
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={onKey}
        />
        <Button type="submit" size="sm" disabled={!writable || !command.trim()}>
          <SendHorizontal /> Send
        </Button>
      </form>
      <div className="flex flex-wrap justify-between gap-2 border-t px-4 py-2.5 text-[11px] text-muted-foreground sm:px-5">
        <span><kbd className="font-mono text-foreground/70">↑ ↓</kbd> Command history <span className="mx-1.5 text-muted-foreground/40">·</span> <kbd className="font-mono text-foreground/70">Enter</kbd> to send</span>
        <span>{follow ? "Following output" : "Auto-scroll paused"}</span>
      </div>
    </div>
  );
}
