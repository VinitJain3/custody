"use client";
import { useState } from "react";
import { api, useApi } from "@/lib/api";
import { ROLE_LABEL } from "@/lib/constants";
import { Spinner } from "@/components/ui";

export default function Login() {
  const { data } = useApi<{ accounts: any[]; password: string | null }>("auth/demo-accounts", 60_000);
  const { data: teams } = useApi<any[]>("auth/teams", 60_000);
  const [creating, setCreating] = useState(false), [name, setName] = useState(""), [teamId, setTeamId] = useState("");
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState("");
  async function signIn(e: string, p: string) {
    setBusy(e); setError("");
    try { await api("auth/login", "POST", { email: e, password: p }); location.href = "/overview"; }
    catch (x) { setError((x as Error).message); setBusy(""); }
  }
  async function register() {
    setBusy("new"); setError("");
    try { await api("auth/signup", "POST", { name, email, password, teamId }); location.href = "/overview"; }
    catch (x) { setError((x as Error).message); setBusy(""); }
  }
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="flex flex-col justify-center bg-nav px-8 py-12 text-white lg:px-16">
        <p className="text-lg font-semibold">Custody</p>
        <h1 className="mt-6 max-w-md text-4xl leading-tight">Every key has a borrower, a purpose, a limit and an end date.</h1>
        <p className="mt-4 max-w-md text-slate-300">No complete record, no key. A prototype for the fictional company Kestrel. All data is invented and no real credentials are created.</p>
      </section>
      <section className="flex flex-col justify-center px-6 py-10 lg:px-16">
        <form className="max-w-md space-y-3" onSubmit={(e) => { e.preventDefault(); creating ? register() : signIn(email, password); }}>
          <h2 className="text-xl">{creating ? "Create an account" : "Sign in"}</h2>
          {creating && <><label className="block"><span className="label">Full name</span><input className="input" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label className="block"><span className="label">Team</span><select className="input" required value={teamId} onChange={(e) => setTeamId(e.target.value)}><option value="">Choose your team</option>{teams?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label></>}
          <label className="block"><span className="label">Email</span><input className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label className="block"><span className="label">Password</span><input className="input" type="password" autoComplete={creating ? "new-password" : "current-password"} required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <button className="btn btn-primary w-full" disabled={!!busy}>{creating ? "Create account" : "Sign in"}</button>
          <button type="button" className="cursor-pointer text-sm text-brand underline" onClick={() => { setCreating(!creating); setError(""); }}>{creating ? "I already have an account" : "Create an account"}</button>
        </form>
        {!!data?.accounts.length && (
          <div className="mt-8 max-w-md">
            <p className="mb-2 text-xs font-medium text-amber-700">DEMO FEATURE · one click signs you in as a seeded user</p>
            <div className="grid gap-2 sm:grid-cols-2">{data.accounts.map((a) => (
              <button key={a.email} className="btn !justify-between text-left" disabled={!!busy} onClick={() => signIn(a.email, data.password!)}>
                <span><span className="block">{a.name}</span><span className="block text-xs font-normal text-mute">{ROLE_LABEL[a.role]} · {a.team}</span></span>{busy === a.email && <Spinner />}
              </button>))}</div>
          </div>
        )}
      </section>
    </main>
  );
}
