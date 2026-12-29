"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { channelLabel } from "@/lib/attribution";
import { sourceLabel } from "@/lib/source-labels";
import { formatDateTime, formatWhen, formatMoney, timeSince } from "@/lib/format";
import { adNames, COLORS, STATUSES, type Lead } from "@/lib/leads";
import { answerValue, dataColumns, showsFixed, type SheetColumn } from "@/lib/sheet-columns";
import { deleteLeads } from "../actions";
import { ColorCell, EventChips, FieldCell, HistoryButton, moneyDisplay, NextContactCell, NotesCell, phoneDisplay, StageCell, STATUS_STYLE, StatusCell, TextCell, WhatsAppButton } from "./lead-fields";
import { usePanel } from "./panel-context";

const path = (url: string | null) => {
  if (!url) return "—";
  try {
    const u = new URL(url);
    return u.pathname === "/" ? u.hostname : u.pathname;
  } catch {
    return url;
  }
};

const muted = (v: string | null | undefined) => v || <span className="text-zinc-300">—</span>;

function AdCell({ name, id }: { name: string | null; id: string | null }) {
  return (
    <td className="max-w-48 px-2 py-1.5 text-xs">
      <div className="break-words">{muted(name)}</div>
      {id && <div className="font-mono text-zinc-500">#{id}</div>}
    </td>
  );
}

/** Which ad identifiers arrived with the lead (Meta matches the sale with them). */
const metaIds = (lead: Lead) =>
  [lead.fbc && "fbc", lead.fbp && "fbp", lead.gclid && "gclid"].filter((v): v is string => Boolean(v));

function MetaIdsCell({ lead }: { lead: Lead }) {
  const ids = metaIds(lead);
  return (
    <td className="whitespace-nowrap px-2 py-1.5 text-xs" title={lead.fbc ?? undefined}>
      {ids.length ? (
        <span className="flex gap-1">
          {ids.map((id) => (
            <span key={id} className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-emerald-800">
              {id} ✓
            </span>
          ))}
        </span>
      ) : (
        <span className="text-zinc-400">sem clique do anúncio</span>
      )}
    </td>
  );
}

/** One answer (read as sent) or added column (filled in by the attendant). */
function DataCell({ lead, column }: { lead: Lead; column: SheetColumn }) {
  if (column.kind === "custom") {
    return (
      <td className="px-1 py-0.5">
        <FieldCell lead={lead} field={column.key} label={column.label} className="w-44" />
      </td>
    );
  }
  const value = answerValue(lead.extra?.[column.key]);
  return <td className="min-w-32 max-w-60 break-words px-2 py-1.5 text-xs">{muted(value)}</td>;
}

/**
 * One card per lead: the phone layout of the sheet, and the follow-ups page.
 * Closed it shows who the lead is (name, phone, status, WhatsApp); a tap opens
 * everything the attendant fills in.
 */
export function LeadCard({
  lead,
  selectable = false,
  selected = false,
  onToggle,
  lpEvents,
  renderedAt,
  crm = false,
}: {
  lead: Lead;
  selectable?: boolean;
  selected?: boolean;
  onToggle?: () => void;
  /** Commercial events fired on the landing page. */
  lpEvents?: string[];
  renderedAt: string;
  crm?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const now = new Date(renderedAt);
  const names = adNames(lead);
  const { columns } = usePanel();
  const fields = dataColumns(columns);
  const custom = fields.filter((c) => c.kind === "custom");
  const answers = fields.filter((c) => c.kind === "answer").map((c) => [c.label, answerValue(lead.extra?.[c.key])]);
  return (
    <li
      className={`overflow-hidden rounded-2xl border bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] ${
        selected ? "border-red-300 bg-red-50/50" : "border-zinc-200/80"
      } ${lead.color ? `border-l-4 ${COLORS[lead.color].border}` : ""}`}
    >
      <div className={`flex gap-3 px-3.5 py-3 ${crm ? "flex-col items-stretch gap-2" : "items-center"}`}>
        {selectable && (
          <input type="checkbox" className="size-5 shrink-0" aria-label={`Selecionar ${lead.code}`} checked={selected} onChange={onToggle} />
        )}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left"
        >
          <span className="flex w-full items-center gap-2">
            <span className={`text-[15px] font-semibold text-zinc-900 ${crm ? "break-words" : "truncate"}`}>{lead.name || "Sem nome"}</span>
            {!crm && <span className={`ml-auto shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLE[lead.status]}`}>
              {STATUSES[lead.status]}
            </span>}
          </span>
          <span className="flex w-full items-center gap-2 text-sm text-zinc-600">
            <span className={`truncate tabular-nums ${lead.phone ? "" : "text-amber-700"}`}>{lead.phone ? phoneDisplay(lead.phone) : "Sem telefone"}</span>
            <span className="ml-auto shrink-0 text-xs text-zinc-400">{timeSince(lead.created_at, now)}</span>
          </span>
          {(lead.next_contact_at || lead.sale_value != null || lead.stage) && (
            <span className="flex w-full flex-wrap items-center gap-x-2 text-xs text-zinc-600">
              {lead.stage && <span className="truncate">{lead.stage}</span>}
              {lead.next_contact_at && <span>Retorno: {formatWhen(lead.next_contact_at, now)}</span>}
              {lead.sale_value != null && <span className="font-medium tabular-nums">{formatMoney(lead.sale_value)}</span>}
            </span>
          )}
          <span className="flex w-full items-center gap-1.5 text-xs text-zinc-500">
            <span className="rounded-md bg-zinc-100 px-1.5 py-px font-mono text-[11px] text-zinc-700">{lead.code}</span>
            <span className="truncate">{channelLabel(lead.channel)} · {sourceLabel(lead.source)}</span>
            <svg aria-hidden viewBox="0 0 20 20" className={`ml-auto size-4 shrink-0 text-zinc-400 transition ${open ? "rotate-180" : ""}`}>
              <path d="M5 8l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </button>
        {lead.phone && <WhatsAppButton lead={lead} compact />}
      </div>
      {open && (
        <div className="flex flex-col gap-2 border-t border-zinc-100 bg-zinc-50/60 px-3.5 pb-3 pt-3">
          <span className="text-xs text-zinc-500">Entrou em {formatDateTime(lead.created_at)}</span>
          {lpEvents && lpEvents.length > 0 && <EventChips events={lpEvents} />}
          <TextCell lead={lead} field="name" placeholder="Nome" className="w-full" />
          <TextCell lead={lead} field="phone" placeholder="Preencher telefone" display={phoneDisplay} className="w-full" />
          <div className="flex items-center justify-between gap-2">
            <StageCell lead={lead} className="w-full" />
            <ColorCell lead={lead} />
          </div>
          <NextContactCell lead={lead} />
          <div className="grid grid-cols-2 gap-2">
            <TextCell lead={lead} field="sale_value" placeholder="Valor R$" display={moneyDisplay} className="w-full" />
            <StatusCell lead={lead} />
          </div>
          <NotesCell lead={lead} />
          {custom.map((c) => (
            <label key={c.key} className="flex items-center gap-2 text-xs text-zinc-500">
              <span className="w-28 shrink-0 truncate">{c.label}</span>
              <div className="flex-1">
                <FieldCell lead={lead} field={c.key} label={c.label} className="w-full" />
              </div>
            </label>
          ))}
          <div className="flex items-center justify-between gap-2">
            <details className="min-w-0 flex-1 text-sm">
              <summary className="cursor-pointer py-1 text-zinc-600">Origem e respostas</summary>
              <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                {[
                  ["Campanha", names.campaign],
                  ["Conjunto", names.adset],
                  ["Anúncio", names.ad],
                  ["Fonte", [lead.utm_source, lead.utm_medium].filter(Boolean).join(" / ")],
                  ["Página", lead.landing_url],
                  ["Dispositivo", lead.device],
                  ["Cliques", String(lead.clicks)],
                  ["Meta", metaIds(lead).join(" · ")],
                  ...answers,
                ]
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-zinc-500">{k}</dt>
                      <dd className="break-all">{v}</dd>
                    </div>
                  ))}
              </dl>
            </details>
            <HistoryButton lead={lead} className="self-start py-1" />
          </div>
        </div>
      )}
    </li>
  );
}

/** Confirmation step before rows are deleted for good. */
function DeleteDialog({
  leads,
  onCancel,
  onConfirm,
  pending,
  error,
}: {
  leads: Lead[];
  onCancel: () => void;
  onConfirm: () => void;
  pending: boolean;
  error: string | null;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-t-xl bg-white p-5 shadow-xl sm:rounded-lg">
        <h2 className="text-base font-semibold">
          Excluir {leads.length} {leads.length === 1 ? "linha" : "linhas"}?
        </h2>
        <p className="mt-2 text-sm text-zinc-600">
          Esta ação não pode ser desfeita. As visitas e cliques dessas linhas também saem dos indicadores.
        </p>
        <ul className="mt-3 max-h-40 overflow-auto rounded border border-zinc-200 text-sm">
          {leads.map((l) => (
            <li key={l.id} className="flex justify-between gap-2 border-b border-zinc-100 px-3 py-1.5 last:border-0">
              <span>
                <span className="font-mono text-xs">{l.code}</span> {l.name ?? "Sem nome"}
              </span>
              <span className="text-xs text-zinc-500">{formatDateTime(l.created_at)}</span>
            </li>
          ))}
        </ul>
        {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={onCancel} disabled={pending}>
            Cancelar
          </Button>
          <Button variant="danger" onClick={onConfirm} disabled={pending}>
            {pending ? "Excluindo..." : "Excluir definitivamente"}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function LeadSheet({ leads, lpEvents = {}, renderedAt }: { leads: Lead[]; lpEvents?: Record<string, string[]>; renderedAt: string }) {
  const now = new Date(renderedAt);
  const { slug, isAdmin: canDelete, columns } = usePanel();
  const fields = dataColumns(columns);
  const show = (key: Parameters<typeof showsFixed>[1]) => showsFixed(columns, key);
  const label = (key: string) => columns.find((c) => c.key === key && c.kind === "fixed")?.label ?? key;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [deleting, startDelete] = useTransition();
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const visibleSelected = leads.filter((l) => selected.has(l.id));
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allSelected = leads.length > 0 && visibleSelected.length === leads.length;


  return (
    <div className="flex flex-col gap-2">
      {canDelete && visibleSelected.length > 0 && (
        <div className="sticky top-0 z-20 flex flex-wrap items-center gap-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm">
          <span>
            {visibleSelected.length} {visibleSelected.length === 1 ? "linha selecionada" : "linhas selecionadas"}
          </span>
          <Button variant="danger" onClick={() => setConfirming(true)}>
            Excluir linhas
          </Button>
          <button className="text-zinc-600 hover:underline" onClick={() => setSelected(new Set())}>
            Limpar seleção
          </button>
        </div>
      )}
      {confirming && (
        <DeleteDialog
          leads={visibleSelected}
          pending={deleting}
          error={deleteError}
          onCancel={() => {
            setConfirming(false);
            setDeleteError(null);
          }}
          onConfirm={() =>
            startDelete(async () => {
              const result = await deleteLeads(slug, visibleSelected.map((l) => l.id));
              if (result.error) {
                setDeleteError(result.error);
              } else {
                setConfirming(false);
                setSelected(new Set());
              }
            })
          }
        />
      )}
      <ul className="flex flex-col gap-2 md:hidden">
        {leads.map((lead) => (
          <LeadCard
            key={lead.id}
            lead={lead}
            lpEvents={lpEvents[lead.id]}
            renderedAt={renderedAt}
            selectable={canDelete}
            selected={selected.has(lead.id)}
            onToggle={() => toggle(lead.id)}
          />
        ))}
      </ul>
    <div className="hidden overflow-x-auto rounded-2xl border border-zinc-200/80 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] md:block">
      <table className="w-max min-w-full border-collapse text-left text-sm">
        <thead className="sticky top-0 bg-zinc-50/90 text-[11px] uppercase tracking-wider text-zinc-500 backdrop-blur">
          <tr className="border-b border-zinc-200">
            {canDelete && (
              <th className="px-2 py-2">
                <input
                  type="checkbox"
                  aria-label="Selecionar todas"
                  checked={allSelected}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(leads.map((l) => l.id)))}
                />
              </th>
            )}
            {[
              ["entrada", "Entrada"],
              ["cod", "Cód."],
              ["nome", "Nome"],
              ["telefone", "Telefone"],
              ["cor", "Qualidade"],
              ["etapa", "Etapa"],
              ["retorno", "Retorno"],
              ["valor", "Valor"],
              ["status", "Status"],
              ...(show("lp_events") ? [["lp_events", label("lp_events")]] : []),
              ...fields.map((c) => [`f:${c.key}`, c.label]),
              ...(["origin", "campaign", "adset", "ad", "page", "device", "clicks", "meta_ids"] as const)
                .filter((k) => show(k))
                .map((k) => [k, label(k)]),
              ["historico", ""],
            ].map(([key, h]) => (
              <th key={key} className={`px-2 py-2 font-medium ${key.startsWith("f:") ? "min-w-32 max-w-60 align-bottom normal-case tracking-normal" : "whitespace-nowrap"}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {leads.map((lead) => (
            <tr
              key={lead.id}
              className={`align-top ${selected.has(lead.id) ? "bg-red-50/60" : lead.color ? COLORS[lead.color].row : "hover:bg-zinc-50/60"}`}
            >
              {canDelete && (
                <td className="px-2 py-2">
                  <input
                    type="checkbox"
                    aria-label={`Selecionar ${lead.code}`}
                    checked={selected.has(lead.id)}
                    onChange={() => toggle(lead.id)}
                  />
                </td>
              )}
              <td className="whitespace-nowrap px-2 py-1.5 text-xs">
                <div>{formatDateTime(lead.created_at)}</div>
                <div className="text-zinc-500">{timeSince(lead.created_at, now)}</div>
              </td>
              <td className="px-2 py-1.5">
                <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-xs text-white">{lead.code}</span>
              </td>
              <td className="px-1 py-0.5">
                <TextCell lead={lead} field="name" placeholder="Nome" />
              </td>
              <td className="px-1 py-0.5">
                <div className="flex items-start gap-1">
                  <TextCell lead={lead} field="phone" placeholder="Preencher" display={phoneDisplay} />
                  <div className="pt-1">
                    <WhatsAppButton lead={lead} compact />
                  </div>
                </div>
              </td>
              <td className="px-2 py-1.5">
                <ColorCell lead={lead} />
              </td>
              <td className="px-1 py-1">
                <StageCell lead={lead} />
              </td>
              <td className="w-44 px-1 py-1">
                <NextContactCell lead={lead} className="w-44" />
              </td>
              <td className="px-1 py-0.5">
                <TextCell lead={lead} field="sale_value" placeholder="R$" display={moneyDisplay} className="w-28" />
              </td>
              <td className="px-2 py-1">
                <StatusCell lead={lead} />
              </td>
              {show("lp_events") && (
                <td className="min-w-40 max-w-56 px-2 py-1.5">
                  {lpEvents[lead.id]?.length ? <EventChips events={lpEvents[lead.id]} max={6} /> : <span className="text-xs text-zinc-300">—</span>}
                </td>
              )}
              {fields.map((c) => (
                <DataCell key={c.key} lead={lead} column={c} />
              ))}
              {show("origin") && (
                <td className="whitespace-nowrap px-2 py-1.5">
                  {channelLabel(lead.channel)}
                  <div className="text-xs text-zinc-500">{sourceLabel(lead.source)}</div>
                </td>
              )}
              {show("campaign") && (
                <td className="max-w-48 px-2 py-1.5 text-xs">
                  <div className="break-words">{muted(adNames(lead).campaign)}</div>
                  {lead.campaign_id && <div className="font-mono text-zinc-500">#{lead.campaign_id}</div>}
                  <div className="text-zinc-500">
                    {lead.utm_source}
                    {lead.utm_medium && ` / ${lead.utm_medium}`}
                  </div>
                </td>
              )}
              {show("adset") && <AdCell name={adNames(lead).adset} id={lead.adset_id} />}
              {show("ad") && <AdCell name={adNames(lead).ad} id={lead.ad_id} />}
              {show("page") && (
                <td className="max-w-40 truncate px-2 py-1.5 text-xs" title={lead.landing_url ?? undefined}>
                  {path(lead.landing_url)}
                </td>
              )}
              {show("device") && <td className="px-2 py-1.5 text-xs">{muted(lead.device)}</td>}
              {show("clicks") && <td className="px-2 py-1.5 text-center">{lead.clicks}</td>}
              {show("meta_ids") && <MetaIdsCell lead={lead} />}
              <td className="px-2 py-1.5">
                <HistoryButton lead={lead} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </div>
  );
}
