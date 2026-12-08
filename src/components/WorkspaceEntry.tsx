import Link from "next/link";
import type { ReactNode } from "react";
import { logout } from "../lib/workspace/auth-actions";

export function WorkspaceEntry({
  title,
  signedIn = false,
  children,
}: {
  title: string;
  signedIn?: boolean;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center px-5 py-12">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-slate-950 shadow-sm md:p-8">
        <p className="text-sm font-semibold text-teal-700">MargSuraksha · Khagaria</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">{title}</h1>
        <div className="mt-5 space-y-4">{children}</div>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4 text-sm">
          <Link href="/demo" className="font-semibold text-teal-700 underline">Open the no-key demo</Link>
          {signedIn && <form action={logout}><button type="submit" className="underline">Log out</button></form>}
        </div>
      </div>
    </main>
  );
}
