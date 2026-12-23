/**
 * No database: the tables live in memory and are saved in the visitor's browser.
 * This supports the queries the app makes, in the shape Prisma's client uses, so the rules stay unchanged.
 */
import type { PrismaClient, Prisma } from "@prisma/client";
import { MODELS } from "./model";

type Row = Record<string, any>;
type Data = { tables: Record<string, Row[]>; seq: number };
const STORE = "custody-data";
const empty = (): Data => ({ tables: Object.fromEntries(Object.keys(MODELS).map((m) => [m, []])), seq: 0 });
let data = empty();

/* Dates are kept as Date objects in memory and tagged when saved. */
const encode = () => JSON.stringify(data, function (this: Row, k, v) { return this[k] instanceof Date ? { $d: this[k].toISOString() } : v; });
const decode = (s: string): Data => JSON.parse(s, (_k, v) => (v && typeof v === "object" && typeof v.$d === "string" ? new Date(v.$d) : v));
const storage = () => (typeof localStorage === "undefined" ? null : localStorage);
export function load() { const s = storage()?.getItem(STORE); data = s ? decode(s) : storage() ? empty() : data; }
export function save() { storage()?.setItem(STORE, encode()); }
export function clear() { data = empty(); }

const plain = (v: any) => (v instanceof Date ? v.getTime() : v);
function test(value: any, cond: any): boolean {
  if (cond === null) return value === null || value === undefined;
  if (typeof cond !== "object" || cond instanceof Date) return plain(value) === plain(cond);
  const fold = (x: any) => (cond.mode === "insensitive" && typeof x === "string" ? x.toLowerCase() : plain(x));
  return Object.entries(cond).every(([op, want]: [string, any]) => {
    if (want === undefined || op === "mode") return true;
    const has = value !== null && value !== undefined;
    switch (op) {
      case "equals": return want === null ? !has : fold(value) === fold(want);
      case "in": return want.some((w: any) => plain(w) === plain(value));
      case "notIn": return has && !want.some((w: any) => plain(w) === plain(value));
      case "not": return want === null ? has : has && !test(value, want);
      case "lt": return has && plain(value) < plain(want);
      case "lte": return has && plain(value) <= plain(want);
      case "gt": return has && plain(value) > plain(want);
      case "gte": return has && plain(value) >= plain(want);
      case "contains": return has && fold(value).includes(fold(want));
      case "startsWith": return has && fold(value).startsWith(fold(want));
      default: throw new Error(`Unsupported filter: ${op}`);
    }
  });
}
function matches(row: Row, where: any = {}): boolean {
  return Object.entries(where).every(([k, v]: [string, any]) => {
    if (v === undefined) return true;
    if (k === "OR") return v.some((w: any) => matches(row, w));
    if (k === "AND") return [v].flat().every((w: any) => matches(row, w));
    if (k === "NOT") return ![v].flat().some((w: any) => matches(row, w));
    return test(row[k], v);
  });
}
/* Empty values sort last going up and first going down, as PostgreSQL does. */
function sort(rows: Row[], orderBy: any) {
  if (!orderBy) return rows;
  const keys = [orderBy].flat().flatMap((o: any) => Object.entries(o)) as [string, "asc" | "desc"][];
  return rows.sort((a, b) => {
    for (const [k, dir] of keys) {
      const x = plain(a[k]) ?? null, y = plain(b[k]) ?? null;
      if (x === y) continue;
      const c = x === null ? 1 : y === null ? -1 : x < y ? -1 : 1;
      return dir === "desc" ? -c : c;
    }
    return 0;
  });
}
function shape(model: string, row: Row, args: any = {}): Row {
  const out: Row = args.select ? {} : structuredClone(row);
  if (args.select) for (const k in args.select) if (args.select[k]) out[k] = structuredClone(row[k]);
  for (const [name, inner] of Object.entries<any>(args.include ?? {})) {
    if (!inner) continue;
    const [target, many, from, to] = MODELS[model].relations![name];
    const sub = inner === true ? {} : inner;
    const found = sort(data.tables[target].filter((r) => row[from] != null && r[to] === row[from] && matches(r, sub.where)), sub.orderBy).map((r) => shape(target, r, sub));
    out[name] = many ? found : found[0] ?? null;
  }
  return out;
}
/* JSON columns come back as plain JSON, like a database. */
const stored = (v: any) => (v instanceof Date ? new Date(v) : v && typeof v === "object" ? JSON.parse(JSON.stringify(v)) : v);
function write(row: Row, values: Row) {
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined) continue;
    if (v && typeof v === "object" && "increment" in v) row[k] += v.increment;
    else if (v && typeof v === "object" && "decrement" in v) row[k] -= v.decrement;
    else row[k] = stored(v);
  }
}
function insert(model: string, values: Row) {
  const m = MODELS[model], row: Row = {};
  for (const [f, def] of Object.entries(m.fields)) row[f] = def;
  if (m.auto) row[m.auto[0]] = m.auto[1] === "int" ? ++data.seq : `c${String(++data.seq).padStart(8, "0")}`;
  if (m.updatedAt) row[m.updatedAt] = new Date();
  write(row, values);
  for (const unique of ["id", "key", "publicId", "keyId", "tokenHash"]) {
    if (unique in m.fields && row[unique] != null && data.tables[model].some((r) => r[unique] === row[unique])) throw new Error(`${model}.${unique} already exists.`);
  }
  data.tables[model].push(row);
  return row;
}
function table(model: string) {
  const rows = () => data.tables[model];
  const find = (a: any = {}) => {
    const found = sort(rows().filter((r) => matches(r, a.where)), a.orderBy);
    return found.slice(a.skip ?? 0, a.take === undefined ? undefined : (a.skip ?? 0) + a.take);
  };
  const touch = (row: Row, values: Row) => { write(row, values); const u = MODELS[model].updatedAt; if (u) row[u] = new Date(); };
  const need = (row: Row | undefined) => { if (!row) throw new Error(`No ${model} found.`); return row; };
  return {
    findMany: async (a?: any) => find(a).map((r) => shape(model, r, a)),
    findFirst: async (a?: any) => { const r = find(a)[0]; return r ? shape(model, r, a) : null; },
    findUnique: async (a: any) => { const r = find(a)[0]; return r ? shape(model, r, a) : null; },
    findUniqueOrThrow: async (a: any) => shape(model, need(find(a)[0]), a),
    count: async (a?: any) => find(a).length,
    create: async (a: any) => shape(model, insert(model, a.data), a),
    createMany: async (a: any) => { for (const d of [a.data].flat()) insert(model, d as Row); return { count: [a.data].flat().length }; },
    update: async (a: any) => { const r = need(rows().find((x) => matches(x, a.where))); touch(r, a.data); return shape(model, r, a); },
    updateMany: async (a: any) => { const found = rows().filter((r) => matches(r, a.where)); found.forEach((r) => touch(r, a.data)); return { count: found.length }; },
    deleteMany: async (a: any = {}) => { const keep = rows().filter((r) => !matches(r, a.where)); const count = rows().length - keep.length; data.tables[model] = keep; return { count }; },
  };
}
const client: Record<string, unknown> = Object.fromEntries(Object.keys(MODELS).map((m) => [m[0].toLowerCase() + m.slice(1), table(m)]));
/* All or nothing: a failed step leaves the tables as they were. Callers run one at a time (see router.ts). */
client.$transaction = async (fn: (t: unknown) => Promise<unknown>) => {
  const before = encode();
  try { return await fn(client); } catch (e) { data = decode(before); throw e; }
};

export const db = client as unknown as PrismaClient;
export type Tx = Prisma.TransactionClient;
export const tx = <T>(fn: (t: Tx) => Promise<T>) => db.$transaction(fn);
