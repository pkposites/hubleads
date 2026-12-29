"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

/** Sections of the client's panel; "Integrações" only when the client lets attendants configure them. */
export function PanelNav({ slug, queue, integrations }: { slug: string; queue: number; integrations?: () => Promise<void> }) {
  const pathname = usePathname();
  // The tapped tab lights up at once, before the page arrives.
  const [tapped, setTapped] = useState<{ href: string; from: string } | null>(null);
  const current = tapped && tapped.from === pathname ? tapped.href : pathname;
  const tabs = [
    { href: `/w/${slug}`, label: "Leads" },
    { href: `/w/${slug}/crm`, label: "CRM" },
    { href: `/w/${slug}/atender`, label: "Retornos", badge: queue },
    { href: `/w/${slug}/metricas`, label: "Métricas" },
    { href: `/w/${slug}/mensagens`, label: "Mensagens" },
  ];
  return (
    <nav className="flex gap-1" aria-label="Seções">
      {tabs.map((t) => {
        const active = current === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            onClick={() => t.href !== pathname && setTapped({ href: t.href, from: pathname })}
            aria-current={pathname === t.href ? "page" : undefined}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition active:scale-95 sm:py-1.5 ${active ? "bg-zinc-900 text-white shadow-sm" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"}`}
          >
            {t.label}
            {t.badge ? (
              <span
                className={`min-w-5 rounded-full px-1.5 text-center text-xs font-semibold tabular-nums ${active ? "bg-white text-zinc-900" : "bg-red-600 text-white"}`}
                aria-label={`${t.badge} retornos para hoje`}
              >
                {t.badge}
              </span>
            ) : null}
          </Link>
        );
      })}
      {integrations && (
        <form action={integrations}>
          <button className="flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 active:scale-95 sm:py-1.5">
            Integrações
          </button>
        </form>
      )}
    </nav>
  );
}
