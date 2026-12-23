import { db, type Tx } from "./db";
/** Demo clock: starts at 22 Dec 2026 14:10 UTC, runs at real speed, and can be moved forward. */
export const DEMO_START = new Date("2026-12-22T14:10:00Z");
export const MIN = 60_000, DAY = 86_400_000;
export async function now(t: Tx | typeof db = db): Promise<Date> {
  const s = await t.setting.findUnique({ where: { id: 1 } });
  if (!s) return new Date(DEMO_START);
  return new Date(s.demoAnchor.getTime() + (Date.now() - s.realAnchor.getTime()));
}
export async function advance(minutes: number) {
  const s = await db.setting.findUniqueOrThrow({ where: { id: 1 } });
  await db.setting.update({ where: { id: 1 }, data: { demoAnchor: new Date(s.demoAnchor.getTime() + minutes * MIN) } });
}
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
export const addMin = (d: Date, n: number) => new Date(d.getTime() + n * MIN);
export const fmtDate = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const fmtTime = (d: Date) => d.toISOString().slice(11, 16);
