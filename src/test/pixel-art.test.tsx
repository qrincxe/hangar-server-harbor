import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BlockIcon, PixelAvatar, PlayerHead } from "@/components/pixel-art";

describe("pixel art", () => {
  it("draws the same face for the same account and a different one for another", () => {
    const admin = renderToStaticMarkup(<PixelAvatar name="admin" />);
    expect(renderToStaticMarkup(<PixelAvatar name="Admin" />)).toBe(admin);
    expect(renderToStaticMarkup(<PixelAvatar name="builder_sam" />)).not.toBe(admin);
    expect(admin.match(/<rect/g)).toHaveLength(64);
  });

  it("never asks an outside site for a skin in the demo preview", () => {
    expect(renderToStaticMarkup(<PlayerHead name="Notch" />)).not.toContain("mc-heads");
  });

  it("gives each server software its own block", () => {
    expect(renderToStaticMarkup(<BlockIcon software="vanilla" />)).not.toBe(renderToStaticMarkup(<BlockIcon software="paper" />));
  });
});
