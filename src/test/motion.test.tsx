import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnimatedNumber } from "@/components/motion";
import { Server } from "@/components/icons";

describe("Stable first render", () => {
  it("shows the current metric immediately rather than resetting to zero on navigation", () => {
    expect(renderToStaticMarkup(<AnimatedNumber value={38} />)).toContain(">38</span>");
  });
  it("renders bundled Solar icon paths without waiting for a remote request", () => {
    const markup = renderToStaticMarkup(<Server className="size-4" />);
    expect(markup).toContain("<svg");
    expect(markup).toContain("<path");
  });
});
