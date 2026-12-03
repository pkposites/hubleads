import Link from "next/link";
import { buttonClass, controlClass, EmptyState } from "@/components/ui";
import { CHANNELS } from "@/lib/attribution";
import { SOURCE_LABELS, sourceLabel } from "@/lib/source-labels";
import { call } from "@/lib/db";
import { formatMoney } from "@/lib/format";
import { COLORS, formatRate, isColor, isStatus, rate, STATUSES, type Lead, type Stats } from "@/lib/leads";
import { countTrend, formatRange, periodArgs, rateTrend, resolvePeriod, type Trend } from "@/lib/period";
import { TrendLine } from "@/components/trend";
import { requireWorkspace } from "@/lib/session";
import { LeadSheet } from "./lead-sheet";
import { NewLeadForm } from "./new-lead-form";
import { FiltersToggle } from "./filters-toggle";
import { PeriodPicker } from "./period-picker";
import { SheetColumnsButton } from "./sheet-columns-button";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

function Tile({ label, value, hint, trend }: { label: string; value: string | number; hint?: string; trend?: Trend | null }) {
  return (
    <div className="rounded-2xl border border-zinc-200/80 bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:px-4">
      <div className="text-xs font-medium text-zinc-500">{label}</div>
      <div className="mt-0.5 text-xl font-semibold tracking-tight tabular-nums sm:text-2xl">{value}</div>
      <TrendLine trend={trend ?? null} />
      {hint && <div className="text-xs text-zinc-500">{hint}</div>}
    </div>
  );
}

export default async function SheetPage({ params, searchParams }: PageProps<"/w/[slug]">) {
  const { slug } = await params;
  const sp = await searchParams;
  const period = resolvePeriod({ periodo: first(sp.periodo), de: first(sp.de), ate: first(sp.ate) });
  const status = isStatus(first(sp.status)) ? first(sp.status) : "";
  const channel = first(sp.origem) in CHANNELS ? first(sp.origem) : "";
  const source = first(sp.fonte) in SOURCE_LABELS ? first(sp.fonte) : "";
  const q = first(sp.q).trim().slice(0, 100);
  const stage = first(sp.etapa).slice(0, 60);
  const color = isColor(first(sp.cor)) || first(sp.cor) === "-" ? first(sp.cor) : "";

  const { token } = await requireWorkspace(slug);
  const [stats, previous, list, sheet] = await Promise.all([
    call<Stats>("lh_stats", { p_token: token, ...periodArgs(period) }),
    period.previous ? call<Stats>("lh_stats", { p_token: token, ...periodArgs(period.previous) }) : null,
    call<{ total: number; rows: Lead[] }>("lh_list_leads", {
      p_token: token,
      ...periodArgs(period),
      p_status: status || null,
      p_channel: channel || null,
      p_source: source || null,
      p_stage: stage || null,
      p_color: color || null,
      p_search: q || null,
      p_limit: 500,
      p_offset: 0,
    }),
    call<{ stages: string[]; hidden_metrics?: string[] }>("lh_sheet_config", { p_token: token }),
  ]);

  const lpEvents = list.rows.length
    ? await call<Record<string, string[]>>("lh_lead_lp_events", { p_token: token, p_lead_ids: list.rows.map((l) => l.id) })
    : {};

  const exportQuery = new URLSearchParams({
    ...period.query,
    ...(status && { status }),
    ...(channel && { origem: channel }),
    ...(source && { fonte: source }),
    ...(stage && { etapa: stage }),
    ...(color && { cor: color }),
    ...(q && { q }),
  });
  const bySource = (stats.by_source ?? []).filter((s) => s.leads > 0);
  const compareText = period.previous ? formatRange(period.previous) : null;
  const trend = (pick: (s: Stats) => number) => (previous ? countTrend(pick(stats), pick(previous)) : null);
  // Tiles the client does not use are hidden in "Colunas e etapas".
  const hidden = new Set(sheet.hidden_metrics ?? []);
  const shown = 6 - [...hidden].length;
  const columns = ["", "lg:grid-cols-1", "lg:grid-cols-2", "lg:grid-cols-3", "lg:grid-cols-4", "lg:grid-cols-5", "lg:grid-cols-6"].at(shown) ?? "lg:grid-cols-6";

  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby="sheet-heading" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 bg-white p-3.5 sm:px-4">
        <div>
          <h1 id="sheet-heading" className="text-lg font-semibold tracking-tight sm:text-xl">Planilha de leads</h1>
          <p className="text-xs text-zinc-500">Consulte e atualize os contatos do período.</p>
        </div>
        <NewLeadForm slug={slug} />
      </section>

      <PeriodPicker
        period={period.key}
        from={period.from}
        to={period.to}
        rangeText={period.key === "tudo" ? "Todo o histórico" : formatRange(period)}
        compareText={compareText}
      />

      <div className="flex flex-wrap items-start justify-between gap-2">
        <FiltersToggle active={Boolean(q || status || channel || source || stage || color)}>
          <form method="get" className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            {Object.entries(period.query).map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
            <select name="status" defaultValue={status} className={`${controlClass} sm:w-40`} aria-label="Status">
              <option value="">Todos os status</option>
              {Object.entries(STATUSES).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <select name="fonte" defaultValue={source} className={`${controlClass} sm:w-44`} aria-label="Fonte">
              <option value="">Todas as fontes</option>
              {Object.entries(SOURCE_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <select name="origem" defaultValue={channel} className={`${controlClass} sm:w-44`} aria-label="Origem">
              <option value="">Todas as origens</option>
              {Object.entries(CHANNELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <select name="etapa" defaultValue={stage} className={`${controlClass} sm:w-44`} aria-label="Etapa">
              <option value="">Todas as etapas</option>
              <option value="-">Sem etapa</option>
              {[...sheet.stages, ...(stage && stage !== "-" && !sheet.stages.includes(stage) ? [stage] : [])].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select name="cor" defaultValue={color} className={`${controlClass} sm:w-40`} aria-label="Qualidade">
              <option value="">Todas as cores</option>
              {Object.entries(COLORS).map(([k, c]) => (
                <option key={k} value={k}>
                  {c.label}
                </option>
              ))}
              <option value="-">Sem cor</option>
            </select>
            <input name="q" aria-label="Buscar leads" defaultValue={q} placeholder="Código, nome, telefone, campanha" className={`${controlClass} col-span-2 sm:w-64`} />
            <button className={`${buttonClass("secondary")} col-span-2 sm:col-span-1`}>Filtrar</button>
          </form>
        </FiltersToggle>
        <details className="group w-full rounded-xl border border-zinc-200/80 bg-white px-3 sm:w-auto">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded-lg text-sm font-medium text-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 [&::-webkit-details-marker]:hidden">
            Mais ações
            <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 shrink-0 text-zinc-500 group-open:rotate-180">
              <path d="m5 8 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </summary>
          <div className="flex flex-wrap items-center gap-2 pb-3">
            <SheetColumnsButton />
            <a href={`/w/${slug}/exportar?${exportQuery}`} className={buttonClass("secondary")}>
              Exportar CSV
            </a>
          </div>
        </details>
      </div>

      {shown > 0 && (
        <details className="group rounded-2xl border border-zinc-200/80 bg-white px-3.5 sm:px-4">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg text-sm font-medium text-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 [&::-webkit-details-marker]:hidden">
            Métricas do período
            <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 shrink-0 text-zinc-500 group-open:rotate-180">
              <path d="m5 8 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </summary>
          <div className="pb-3">
            <div className={`grid grid-cols-2 gap-2 pt-1 sm:gap-3 md:grid-cols-3 ${columns}`}>
              {!hidden.has("conversion") && <Link
                href={`/w/${slug}/metricas?${new URLSearchParams(period.query)}`}
                className="col-span-2 rounded-2xl border border-sky-600/25 bg-sky-600/5 px-3.5 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)] hover:bg-sky-600/10 sm:px-4 md:col-span-1"
              >
                <div className="text-xs font-medium text-zinc-600">Conversão da LP</div>
                <div className="mt-0.5 text-xl font-semibold tracking-tight sm:text-2xl">{formatRate(rate(stats.clicks, stats.visitors))}</div>
                <TrendLine trend={previous ? rateTrend(rate(stats.clicks, stats.visitors), rate(previous.clicks, previous.visitors)) : null} />
                <div className="text-xs text-zinc-600">Ver métricas →</div>
              </Link>}
              {!hidden.has("leads") && <Tile
                label="Leads (todas as fontes)"
                value={stats.leads}
                trend={trend((s) => s.leads)}
                hint={bySource.length > 1 ? bySource.map((s) => `${s.leads} ${sourceLabel(s.source)}`).join(" · ") : bySource[0] && sourceLabel(bySource[0].source)}
              />}
              {!hidden.has("visitors") && <Tile label="Visitantes na LP" value={stats.visitors} trend={trend((s) => s.visitors)} />}
              {!hidden.has("clicks") && <Tile label="Clicaram no WhatsApp" value={stats.clicks} trend={trend((s) => s.clicks)} />}
              {!hidden.has("with_phone") && <Tile
                label="Com telefone"
                value={stats.with_phone}
                trend={trend((s) => s.with_phone)}
                hint={stats.leads ? `${stats.leads - stats.with_phone} a preencher` : undefined}
              />}
              {!hidden.has("sales") && <Tile label="Vendas" value={stats.sales} trend={trend((s) => s.sales)} hint={stats.sales ? formatMoney(stats.revenue) : undefined} />}
            </div>
          </div>
        </details>
      )}

      {list.rows.length === 0 ? (
        <EmptyState title={q || status || channel || source || stage || color ? "Nenhum lead com esses filtros" : "Nenhum lead ainda"}>
          {!(q || status || channel || source || stage || color) &&
            "Assim que um lead chegar (clique no WhatsApp da LP, formulário ou planilha), a linha aparece aqui."}
        </EmptyState>
      ) : (
        <>
          <LeadSheet leads={list.rows} lpEvents={lpEvents} />
          <p className="text-xs text-zinc-500">
            {list.total} {list.total === 1 ? "linha" : "linhas"}
            {list.total > list.rows.length && ` (mostrando as ${list.rows.length} mais recentes; exporte para ver todas)`}.
            A planilha se atualiza sozinha a cada 15 segundos. Clique numa célula para editar.
          </p>
        </>
      )}
    </div>
  );
}
