import Link from "next/link";
import { call } from "@/lib/db";
import type { Template } from "@/lib/leads";
import { vapidPublicKey } from "@/lib/push";
import { requireWorkspace } from "@/lib/session";
import { resolveColumns, type SheetConfig } from "@/lib/sheet-columns";
import { logout, openIntegrations } from "../actions";
import { AutoRefresh } from "./auto-refresh";
import { NewLeadAlert } from "./new-lead-alert";
import { PanelProvider } from "./panel-context";
import { PanelNav } from "./panel-nav";
import { PushToggle } from "./push-toggle";
import { RefreshButton } from "./refresh-button";
import { ThemeToggle, themeScript } from "./theme-toggle";

export default async function PanelLayout({ children, params }: LayoutProps<"/w/[slug]">) {
  const { slug } = await params;
  const { token, workspace } = await requireWorkspace(slug);
  const asAdmin = workspace.role === "admin";
  const [templates, counts, sheet] = await Promise.all([
    call<Template[]>("lh_list_templates", { p_token: token }),
    call<{ waiting: number; due: number; latest: string | null }>("lh_queue_count", { p_token: token }),
    call<SheetConfig>("lh_sheet_config", { p_token: token }),
  ]);
  const columns = resolveColumns(sheet.columns, sheet.answers);

  return (
    <PanelProvider value={{ slug, company: workspace.name, templates, isAdmin: asAdmin, columns, answers: sheet.answers, stages: sheet.stages ?? [], hiddenMetrics: sheet.hidden_metrics ?? [], meta: sheet.meta ?? { schedule: false, purchase: false } }}>
      <div className="lh-panel flex flex-1 flex-col">
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <AutoRefresh key={slug} slug={slug} {...counts} />
        <NewLeadAlert latest={counts.latest} />
        {asAdmin && (
          <div className="flex items-center justify-between gap-3 bg-zinc-900 px-4 py-1.5 text-xs text-zinc-200">
            <span>Você está vendo a planilha como administrador.</span>
            <Link href={`/admin/clientes/${workspace.id}`} className="font-medium text-white hover:underline">
              ← Voltar ao painel mãe
            </Link>
          </div>
        )}
        <header className="sticky top-0 z-20 border-b border-zinc-200/80 bg-white/90 backdrop-blur">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 sm:px-4 sm:py-3">
            <div className="flex min-w-0 items-center gap-2">
              <span className="font-semibold">Cadê o Lead</span>
              <span className="text-sm text-zinc-400">/</span>
              <span className="truncate text-sm font-medium">{workspace.name}</span>
            </div>
            <div className="ml-auto flex items-center gap-1 sm:order-last">
              <ThemeToggle />
              <RefreshButton />
              {/* Admins get notices from the painel mãe bell; here it would tie their device to this client. */}
              {!asAdmin && <PushToggle vapidKey={vapidPublicKey()} />}
              <form action={logout.bind(null, slug)}>
                <button className="px-2 py-1.5 text-sm text-zinc-600 hover:underline">Sair</button>
              </form>
            </div>
            <div className="-mx-3 w-[calc(100%+1.5rem)] overflow-x-auto px-3 sm:mx-0 sm:w-auto sm:px-0">
              <PanelNav slug={slug} queue={counts.due} integrations={workspace.configure && !asAdmin ? openIntegrations.bind(null, slug) : undefined} />
            </div>
          </div>
        </header>
        <main className="flex-1 p-3 sm:p-4">{children}</main>
      </div>
    </PanelProvider>
  );
}
