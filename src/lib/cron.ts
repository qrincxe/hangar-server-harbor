// Turns the schedule form's simple choices into the 5-field cron text the panel stores,
// and describes a stored schedule in plain words.

export type Frequency = "hourly" | "every6" | "daily" | "weekly" | "custom";

export function buildCron(frequency: Frequency, time: string, weekday: number, custom: string): string {
  const [h = "0", m = "0"] = time.split(":");
  const hour = Number.parseInt(h, 10) || 0;
  const minute = Number.parseInt(m, 10) || 0;
  switch (frequency) {
    case "hourly":
      return "0 * * * *";
    case "every6":
      return "0 */6 * * *";
    case "daily":
      return `${minute} ${hour} * * *`;
    case "weekly":
      return `${minute} ${hour} * * ${weekday}`;
    case "custom":
      return custom.trim();
  }
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function describeCron(cron: string): string {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return cron;
  const [min = "", hour = "", dom = "", mon = "", dow = ""] = parts;
  const at = `${hour.padStart(2, "0")}:${min.padStart(2, "0")}`;
  const plain = /^\d+$/;
  if (cron === "0 * * * *") return "Every hour";
  if (min === "0" && /^\*\/\d+$/.test(hour) && dom === "*" && mon === "*" && dow === "*") return `Every ${hour.slice(2)} hours`;
  if (plain.test(min) && plain.test(hour) && dom === "*" && mon === "*" && dow === "*") return `Every day at ${at}`;
  if (plain.test(min) && plain.test(hour) && dom === "*" && mon === "*" && plain.test(dow)) return `Every ${DAYS[Number(dow) % 7] ?? "week"} at ${at}`;
  return cron;
}

export function isValidCron(cron: string): boolean {
  const parts = cron.trim().split(/\s+/);
  return parts.length === 5 && parts.every((p) => /^(\*|\d+(-\d+)?)(\/\d+)?(,(\*|\d+(-\d+)?)(\/\d+)?)*$/.test(p));
}
