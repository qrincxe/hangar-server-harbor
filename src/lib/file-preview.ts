const IMAGE_TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
  gif: "image/gif", bmp: "image/bmp", ico: "image/x-icon", avif: "image/avif", svg: "image/svg+xml",
};

export function imageType(path: string): string | undefined {
  return IMAGE_TYPES[path.split(".").pop()?.toLowerCase() ?? ""];
}

export function fileLanguage(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const languages: Record<string, string> = {
    json: "json", mcmeta: "json", yml: "yaml", yaml: "yaml", toml: "ini", properties: "ini", cfg: "ini", conf: "ini", ini: "ini",
    xml: "xml", md: "markdown", sh: "shell", js: "javascript", lang: "ini",
  };
  return languages[ext] ?? "plaintext";
}