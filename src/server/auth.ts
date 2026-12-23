import { db } from "./db";
import { z } from "zod";
import { AppError } from "./errors";
import { passwordHash } from "./password";
import { audit } from "./record";

/* Who is signed in is kept per tab, so a requester and an approver can be open side by side. */
const KEY = "custody-user";
let memory: string | null = null;
const signedIn = () => (typeof sessionStorage === "undefined" ? memory : sessionStorage.getItem(KEY));
export function setSignedIn(id: string | null) {
  memory = id;
  if (typeof sessionStorage === "undefined") return;
  if (id) sessionStorage.setItem(KEY, id); else sessionStorage.removeItem(KEY);
}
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
  const user = await db.user.create({ data: { name, email, teamId, passwordHash: await passwordHash(password), roleKey: "REQUESTER" } });
  await db.$transaction(async (t) => { await audit(t, user, "Account created", "user", user.id, { category: "security" }); });
  await login(email, password);
}
export async function login(email: string, password: string) {
  const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user?.passwordHash || !user.employed || user.passwordHash !== (await passwordHash(password))) throw new AppError(401, "Email or password is wrong.");
  setSignedIn(user.id);
  return user;
}
export async function logout() { setSignedIn(null); }
export async function currentUser() {
  const id = signedIn();
  if (!id) return null;
  const u = await db.user.findUnique({ where: { id }, include: { team: true, managerOf: true } });
  return u && u.employed ? u : null;
}
export type CurrentUser = NonNullable<Awaited<ReturnType<typeof currentUser>>>;
export async function requireUser(): Promise<CurrentUser> {
  const u = await currentUser();
  if (!u) throw new AppError(401, "Please sign in.");
  return u;
}
