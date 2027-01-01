// Survey windows: how long an invited person has to complete the survey.

export const DURATIONS = [
  { value: "3", label: "3 days" },
  { value: "7", label: "1 week" },
  { value: "14", label: "2 weeks" },
  { value: "30", label: "1 month" },
  { value: "custom", label: "Custom date" },
] as const;

const TZ = "Africa/Kampala";
// East Africa Time has no daylight saving. Make this a per-organisation setting later.
const OFFSET = "+03:00";

const eatDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ }); // YYYY-MM-DD

// Deadlines always end at 23:59:59 EAT on the chosen day. Returns null if invalid or not in the future.
export function resolveDeadline(duration: string, customDate: string): Date | null {
  let day: string;
  if (duration === "custom") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(customDate)) return null;
    day = customDate;
  } else {
    const n = Number(duration);
    if (!Number.isInteger(n) || n < 1 || n > 365) return null;
    day = eatDay(new Date(Date.now() + n * 86400000));
  }
  const d = new Date(`${day}T23:59:59${OFFSET}`);
  return Number.isNaN(d.getTime()) || d.getTime() <= Date.now() ? null : d;
}

export function formatDeadline(value: string | Date): string {
  return (
    new Date(value).toLocaleString("en-GB", {
      timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    }) + " EAT"
  );
}

export function isClosed(value: string | null | undefined): boolean {
  return Boolean(value) && new Date(value as string).getTime() < Date.now();
}

export function daysLeft(value: string): number {
  return Math.max(0, Math.ceil((new Date(value).getTime() - Date.now()) / 86400000));
}
