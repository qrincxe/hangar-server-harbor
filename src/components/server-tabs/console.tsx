import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, Eraser, SendHorizontal } from "@/components/icons";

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
    <div className="panel overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-2.5">
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className={cn("size-2 rounded-full", state === "open" ? "bg-success" : state === "connecting" ? "animate-pulse bg-warning" : "bg-destructive")} />
          {STATE_LABEL[state]}
        </span>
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
        className="h-[52vh] min-h-72 overflow-y-auto bg-background/55 px-4 py-3 font-mono text-[12.5px] leading-relaxed"
      >
        {lines.length === 0 ? <p className="text-muted-foreground">Waiting for output…</p> : null}
        {lines.map((line, i) => (
          <div key={i} className={cn("break-words whitespace-pre-wrap", tone(line))}>
            {line}
          </div>
        ))}
      </div>
      <form
        className="flex items-center gap-2 border-t p-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <span className="pl-1 font-mono text-sm text-primary">&gt;</span>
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
    </div>
  );
}
