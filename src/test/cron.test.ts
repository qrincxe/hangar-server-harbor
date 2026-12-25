import { describe, expect, it } from "vitest";

import { buildCron, describeCron, isValidCron } from "@/lib/cron";
import { javaFor } from "@/lib/format";

describe("schedule timing", () => {
  it("builds a daily schedule at the chosen time", () => {
    expect(buildCron("daily", "04:30", 0, "")).toBe("30 4 * * *");
  });
  it("builds a weekly schedule on the chosen day", () => {
    expect(buildCron("weekly", "06:00", 1, "")).toBe("0 6 * * 1");
    expect(describeCron("0 6 * * 1")).toBe("Every Monday at 06:00");
  });
  it("rejects malformed custom schedules", () => {
    expect(isValidCron("*/15 * * * *")).toBe(true);
    expect(isValidCron("every day")).toBe(false);
    expect(isValidCron("* * * *")).toBe(false);
  });
});

describe("Java compatibility", () => {
  it("picks the Java runtime a Minecraft version needs", () => {
    expect(javaFor("1.16.5")).toBe("8");
    expect(javaFor("1.18.2")).toBe("17");
    expect(javaFor("1.20.4")).toBe("17");
    expect(javaFor("1.20.5")).toBe("21");
    expect(javaFor("1.21.4")).toBe("21");
  });
});
