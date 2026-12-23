/** Demo sign-in only. Everything lives in the visitor's own browser, so this protects nothing secret. */
export const DEMO_PASSWORD = "kestrel-demo";
export async function passwordHash(password: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`custody:${password}`));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
