import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonClass, controlClass } from "@/components/ui";
import { CHANNELS } from "@/lib/attribution";
import { SOURCE_LABELS } from "@/lib/source-labels";
import { call } from "@/lib/db";
import { STATUSES, rate, formatRate, type Lead, type Status } from "@/lib/leads";
import { CRM_PAGE_SIZE, pageBounds, pageNumber } from "@/lib/panel-pagination";
import { periodArgs, resolvePeriod, formatRange } from "@/lib/period";
import { requireWorkspace } from "@/lib/session";
import { LeadCard } from "../lead-sheet";
import { PeriodPicker } from "../period-picker";
import { NewLeadForm } from "../new-lead-form";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const stages = Object.keys(STATUSES) as Status[];
const colors: Record<Status, string> = {
  novo: "bg-sky-500",
  em_atendimento: "bg-amber-500",
  agendado: "bg-violet-500",
  venda: "bg-emerald-500",
  perdido: "bg-zinc-400",
};

export default async function CrmPage({params, searchParams}: PageProps<"/w/[slug]/crm">) {
  const { slug } = await params;
  const sp = await searchParams;
  const { token } = await requireWorkspace(slug);
  const period = resolvePeriod({ periodo: first(sp.periodo), de: first(sp.de), ate: first(sp.ate) });
  const q = first(sp.q).trim().slice(0, 100);
  const channel = Object.hasOwn(CHANNELS, first(sp.origem)) ? first(sp.origem) : "";
  const source = Object.hasOwn(SOURCE_LABELS, first(sp.fonte)) ? first(sp.fonte) : "";
  // One bounded list for each actual lead status, using the existing session-bound RPC.
  // Each result's total is exact for these filters, even if only the first page is rendered.
  const columns = await Promise.all(stages.map(async (status) => {
    const requested = pageNumber(first(sp[`p_${status}`]));
    const result = await call<{total:number; rows:Lead[]}>("lh_list_leads", {
      p_token: token, ...periodArgs(period),
      p_status: status, p_channel: channel || null, p_source: source || null,
      p_search: q || null, p_limit: CRM_PAGE_SIZE, p_offset: (requested - 1) * CRM_PAGE_SIZE
    });
    return {status, requested, ...result, ...pageBounds(result.total, requested, CRM_PAGE_SIZE)};
  }));
  const base = new URLSearchParams({...period.query, ...(q && {q}), ...(channel && {origem: channel}), ...(source && {fonte: source})});
  const listHref = `/w/${slug}?${base}`;
  for (const c of columns) if (c.page > 1) base.set(`p_${c.status}`, String(c.page));
  const href = (status: Status, page: number) => {
    const next = new URLSearchParams(base);
    next.set(`p_${status}`, String(page));
    return `/w/${slug}/crm?${next}#etapa-${status}`;
  };
  if (columns.some((c) => c.requested !== c.page)) redirect(`/w/${slug}/crm?${base}`);
  const renderedAt = new Date().toISOString();
  const total = columns.reduce((n, c) => n + c.total, 0);
  const count = (status: Status) => columns.find((c) => c.status === status)?.total ?? 0;
  const inProgress = count("novo") + count("em_atendimento") + count("agendado");
  const sales = count("venda");

  return <div className="mx-auto flex w-full max-w-[1800px] flex-col gap-5">
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 bg-white p-4 sm:p-5">
      <div>
        <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-sky-700">Operação comercial</div>
        <h1 className="text-2xl font-semibold tracking-tight">CRM · Pipeline</h1>
        <p className="mt-1 text-sm text-zinc-500">Organize e acompanhe os mesmos leads da central, do primeiro contato à venda.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href={listHref} className={buttonClass("secondary")}>Central de leads</Link>
        <NewLeadForm slug={slug} />
      </div>
    </section>
    <PeriodPicker period={period.key} from={period.from} to={period.to} rangeText={period.key === "tudo" ? "Todo o histórico" : formatRange(period)} compareText={null} />
    <form method="get" className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200/80 bg-white p-3">
      {Object.entries(period.query).map(([k,v]) => <input type="hidden" name={k} value={v} key={k}/>)}
      <input name="q" aria-label="Buscar contatos no CRM" defaultValue={q} className={`${controlClass} min-w-48 flex-1`} placeholder="Nome, telefone, código ou campanha" />
      <select name="origem" aria-label="Origem" className={controlClass} defaultValue={channel}>
        <option value="">Todas as origens</option>{Object.entries(CHANNELS).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select>
      <select name="fonte" aria-label="Fonte" className={controlClass} defaultValue={source}>
        <option value="">Todas as fontes</option>{Object.entries(SOURCE_LABELS).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select>
      <button className={buttonClass("secondary")}>Aplicar</button>
      {(q || source || channel) && <Link href={`/w/${slug}/crm?${new URLSearchParams(period.query)}`} className="text-xs underline">Limpar</Link>}
    </form>
    <section aria-label="Indicadores do CRM" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {[["Total", total], ["Em aberto", inProgress], ["Agendados", count("agendado")], ["Vendas", sales]].map(([label,value]) =>
        <div key={label} className="rounded-2xl border border-zinc-200/80 bg-white p-4">
          <div className="text-xs font-medium text-zinc-500">{label}</div><div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
          {label==="Vendas" && <div className="mt-1 text-xs text-zinc-500">{formatRate(rate(sales,total))} dos leads filtrados</div>}
        </div>)}
    </section>
    <div className="flex flex-wrap justify-between gap-2 text-sm text-zinc-500"><span>Contagem por status atual, respeitando os filtros e o período de entrada.</span><span>Abra um cartão para mudar o status e atender.</span></div>
    <div className="grid min-w-0 items-start gap-3 md:grid-cols-2 xl:grid-cols-[repeat(5,minmax(275px,1fr))] xl:overflow-x-auto xl:pb-3">
      {columns.map((c) => <section key={c.status} id={`etapa-${c.status}`} className="min-w-0 rounded-2xl border border-zinc-200/80 bg-zinc-100/60 p-2.5">
        <header className="mb-3 flex items-center gap-2 p-1">
          <span className={`size-2.5 shrink-0 rounded-full ${colors[c.status]}`} aria-hidden="true"/>
          <h2 className="text-sm font-semibold">{STATUSES[c.status]}</h2>
          <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-xs font-semibold tabular-nums">{c.total}</span>
        </header>
        {c.rows.length ? <ul className="flex flex-col gap-2">{c.rows.map((lead) => <LeadCard key={lead.id} lead={lead} renderedAt={renderedAt} crm/>)}</ul> : <p className="rounded-xl border border-dashed border-zinc-300 p-4 text-center text-xs text-zinc-500">Sem leads nesta etapa</p>}
        {c.pages > 1 && <nav aria-label={`Paginação: ${STATUSES[c.status]}`} className="mt-3 flex items-center justify-between gap-1 text-xs">
          {c.page > 1 ? <Link className="rounded bg-white p-2 font-medium hover:underline" href={href(c.status,c.page-1)}>Anterior</Link> : <span/>}
          <span>{c.start}–{c.end} de {c.total}</span>
          {c.page < c.pages ? <Link className="rounded bg-white p-2 font-medium hover:underline" href={href(c.status,c.page+1)}>Próxima</Link> : <span/>}
        </nav>}
      </section>)}
    </div>
    <p className="text-xs text-zinc-500">Nenhum lead duplicado: o status, histórico e integrações são os mesmos da planilha. Ação de atendimento usa as confirmações já existentes.</p>
  </div>;
}
