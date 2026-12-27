import Editor, { loader } from "@monaco-editor/react";
import { useEffect, useRef } from "react";
import * as monaco from "monaco-editor/editor/editor.api.js";
import "monaco-editor/basic-languages/monaco.contribution.js";
import "monaco-editor/language/json/monaco.contribution.js";
import EditorWorker from "monaco-editor/editor/editor.worker.js?worker";
import JsonWorker from "monaco-editor/language/json/json.worker.js?worker";
import { fileLanguage } from "@/lib/file-preview";

// Loaded only inside ClientOnly. Workers and editor assets are bundled locally for the VPS.
globalThis.MonacoEnvironment = {
  getWorker: (_id, label) => label === "json" ? new JsonWorker() : new EditorWorker(),
};
loader.config({ monaco });

export default function FileCodeEditor({ path, value, onChange, onSave, readOnly }: {
  path: string; value: string; onChange: (value: string) => void; onSave: (content?: string) => void; readOnly: boolean;
}) {
  const save = useRef(onSave);
  useEffect(() => { save.current = onSave; }, [onSave]);
  return (
    <Editor
      height="55dvh"
      language={fileLanguage(path)}
      theme="vs-dark"
      value={value}
      onChange={(next) => onChange(next ?? "")}
      onMount={(editor) => {
        editor.addAction({ id: "minepanel.save", label: "Save file", keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS], run: () => save.current(editor.getValue()) });
        editor.focus();
      }}
      options={{ ariaLabel: "File contents", readOnly, automaticLayout: true, fontSize: 13, minimap: { enabled: false }, scrollBeyondLastLine: false, wordWrap: "on", padding: { top: 12, bottom: 12 }, tabSize: 2 }}
    />
  );
}