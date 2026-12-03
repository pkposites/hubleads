"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { AdminRole } from "@/lib/admin";

/** Sections of the admin panel; the current one is highlighted. */
export function NavTabs({ role }: { role: AdminRole }) {
  const path = usePathname();
  const tabs = [
    { href: "/admin", label: "Clientes", active: path === "/admin" || path.startsWith("/admin/clientes"), prefetch: undefined },
    { href: "/admin/leads", label: "Leads", active: path.startsWith("/admin/leads"), prefetch: undefined },
    ...(role !== "conta" ? [{ href: "/admin/novo", label: "Novo cliente", active: path.startsWith("/admin/novo"), prefetch: false }] : []),
    ...(role === "master" ? [{ href: "/admin/gestores", label: "Gestores", active: path.startsWith("/admin/gestores"), prefetch: false }] : []),
  ];
  return (
    <nav
      aria-label="Navegação do painel"
      className="-mx-4 flex min-w-0 items-center gap-1 overflow-x-auto px-4 pb-2 pt-1 text-sm sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 lg:py-0"
    >
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          prefetch={tab.prefetch}
          aria-current={tab.active ? "page" : undefined}
          className={`inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-lg border px-3 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-300 ${
            tab.active
              ? "border-emerald-400/25 bg-emerald-400/15 font-semibold text-emerald-200"
              : "border-transparent font-medium text-zinc-300 hover:bg-white/10 hover:text-white"
          }`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
