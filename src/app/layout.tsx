import "./globals.css";
import type { ReactNode } from "react";
export const metadata = { title: "Custody", description: "Every key has a borrower, a purpose, an access limit and a lifecycle." };
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
