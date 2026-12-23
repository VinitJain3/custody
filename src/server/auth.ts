import { cookies } from "next/headers";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "./db";
import { z } from "zod";
import { AppError } from "./errors";
import { audit } from "./record";

const COOKIE = "kl_session";
export const signupSchema = z.object({
  name: z.string().trim().min(3, "Enter your full name.").max(80), email: z.string().trim().toLowerCase().email("Enter a valid email."),
  password: z.string().min(10, "Use at least 10 characters.").max(100), teamId: z.string().min(1, "Choose your team."),
});

/** New accounts are always requesters. Other roles are assigned by the organisation, never chosen. */
export async function signup(input: unknown) {
  const p = signupSchema.safeParse(input);
  if (!p.success) throw new AppError(400, p.error.issues[0].message);
  const { name, email, password, teamId } = p.data;
  if (!(await db.team.findUnique({ where: { id: teamId } }))) throw new AppError(400, "Choose your team.");
  if (await db.user.findFirst({ where: { OR: [{ email }, { name: { equals: name, mode: "insensitive" } }] } })) throw new AppError(409, "An account with that name or email already exists.");
  const user = await db.user.create({ data: { name, email, teamId, passwordHash: await bcrypt.hash(password, 10), roleKey: "REQUESTER" } });
  await db.$transaction(async (t) => { await audit(t, user, "Account created", "user", user.id, { category: "security" }); });
  await login(email, password);
}
const hash = (t: string) => createHash("sha256").update(t).digest("hex");

export async function login(email: string, password: string) {
  const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user?.passwordHash || !user.employed || !(await bcrypt.compare(password, user.passwordHash))) throw new AppError(401, "Email or password is wrong.");
  const token = randomBytes(32).toString("base64url");
  // Sessions use real time, not the demo clock.
  await db.session.create({ data: { tokenHash: hash(token), userId: user.id, expiresAt: new Date(Date.now() + 12 * 3600_000) } });
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.COOKIE_SECURE === "true" || !!process.env.VERCEL, maxAge: 12 * 3600 });
  return user;
}
export async function logout() {
  const jar = await cookies();
  const t = jar.get(COOKIE)?.value;
  if (t) await db.session.deleteMany({ where: { tokenHash: hash(t) } });
  jar.delete(COOKIE);
}
export async function currentUser() {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t) return null;
  const s = await db.session.findUnique({ where: { tokenHash: hash(t) }, include: { user: { include: { team: true, managerOf: true } } } });
  return s && s.expiresAt.getTime() > Date.now() && s.user.employed ? s.user : null;
}
export type CurrentUser = NonNullable<Awaited<ReturnType<typeof currentUser>>>;
export async function requireUser(): Promise<CurrentUser> {
  const u = await currentUser();
  if (!u) throw new AppError(401, "Please sign in.");
  return u;
}
