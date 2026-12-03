import Link from "next/link";
import { requireAdmin, ROLE_LABEL } from "@/lib/admin";
import { vapidPublicKey } from "@/lib/push";
import { adminLogout } from "../actions";
import { AdminPush } from "./admin-push";
import { NavTabs } from "./nav-tabs";

const keyboardFocus =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-300";

function BrandMark() {
  return (
    <span
      aria-hidden="true"
      className="grid size-9 shrink-0 place-items-center rounded-xl border border-emerald-400/30 bg-emerald-400/15 text-sm font-bold tracking-tight text-emerald-200"
    >
      CL.
    </span>
  );
}

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const { login, role, team } = await requireAdmin();
  const initial = login.trim().charAt(0).toUpperCase() || "?";

  if (team) {
    return (
      <div className="flex flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0d100f]/95 text-zinc-100 backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-6">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <BrandMark />
              <div className="min-w-0 leading-tight">
                <p className="truncate text-sm font-semibold">{team.name}</p>
                <p className="text-xs text-zinc-400">Integrações</p>
              </div>
            </div>
            <Link
              href={`/w/${team.slug}`}
              className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border border-white/15 px-2.5 text-xs font-medium text-zinc-100 transition hover:bg-white/10 sm:px-3 sm:text-sm ${keyboardFocus}`}
            >
              <span aria-hidden="true">←</span> Voltar à planilha
            </Link>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 sm:px-6 sm:py-7">{children}</main>
      </div>
    );
  }

  const pushKey = vapidPublicKey();
  return (
    <div className="flex flex-1 flex-col">
      <a
        href="#conteudo-admin"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-emerald-300 focus:px-3 focus:py-2 focus:font-semibold focus:text-zinc-950"
      >
        Ir para o conteúdo
      </a>
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0d100f]/95 text-zinc-100 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 pt-3 sm:px-6 lg:flex-row lg:items-center lg:gap-5 lg:py-3">
          <div className="flex min-w-0 items-center justify-between gap-3">
            <Link
              href="/admin"
              className={`flex min-w-0 items-center gap-2.5 rounded-lg ${keyboardFocus}`}
              aria-label="Cadê o Lead, início do painel"
            >
              <BrandMark />
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-sm font-semibold tracking-tight">Cadê o Lead</span>
                <span className="block text-xs text-zinc-400">Painel de gestão</span>
              </span>
            </Link>
            <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
              <AdminPush vapidKey={pushKey} role={role} />
              <Link
                href="/admin/conta"
                prefetch={false}
                aria-label="Minha conta"
                className={`grid size-10 place-items-center rounded-lg border border-white/10 bg-white/5 text-sm font-semibold text-white transition hover:bg-white/10 ${keyboardFocus}`}
              >
                <span aria-hidden="true">{initial}</span>
              </Link>
            </div>
          </div>
          <NavTabs role={role} />
          <div className="ml-auto hidden shrink-0 items-center gap-2 text-sm text-zinc-300 lg:flex">
            <AdminPush vapidKey={pushKey} role={role} />
            <Link
              href="/admin/conta"
              prefetch={false}
              className={`flex min-h-10 min-w-0 items-center gap-2 rounded-lg px-2 transition hover:bg-white/10 hover:text-white ${keyboardFocus}`}
              title="Minha conta"
            >
              <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg bg-white/10 text-xs font-semibold text-white">{initial}</span>
              <span className="max-w-28 truncate 2xl:max-w-40">{login}</span>
              <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-xs text-zinc-200">{ROLE_LABEL[role]}</span>
            </Link>
            <form action={adminLogout}>
              <button type="submit" className={`min-h-10 rounded-lg px-2.5 transition hover:bg-white/10 hover:text-white ${keyboardFocus}`}>Sair</button>
            </form>
          </div>
        </div>
      </header>
      <main id="conteudo-admin" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 scroll-mt-32 px-4 py-5 outline-none sm:px-6 sm:py-7">
        {children}
      </main>
    </div>
  );
}
