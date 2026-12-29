"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Button, inputClass } from "@/components/ui";
import { formatDateTime, formatMoney, formatPhone, formatWhen, localAt, toLocalInput } from "@/lib/format";
import { COLORS, fillTemplate, formatMinutes, isColor, LOST_REASONS, parseMoney, STATUSES, type HistoryEntry, type Lead, type LeadColor, type Status } from "@/lib/leads";
import { eventLabel, type LpEvent } from "@/lib/lp-events";
import { whatsappDigits } from "@/lib/normalize";
import { answerLabel } from "@/lib/sheet-columns";
import { leadHistory, logContact, setLeadStatus, updateLeadCustomField, updateLeadField, type EditableField } from "../actions";
import { BottomSheet } from "./bottom-sheet";
import { usePanel } from "./panel-context";

export const STATUS_STYLE: Record<Status, string> = {
  novo: "bg-sky-50 text-sky-800",
  em_atendimento: "bg-amber-50 text-amber-800",
  agendado: "bg-violet-50 text-violet-800",
  venda: "bg-emerald-50 text-emerald-800",
  perdido: "bg-zinc-100 text-zinc-600",
};

/** Keeps local state in step with fresh server data (after a refresh). */
function useSynced<T>(value: T) {
  const [state, setState] = useState(value);
  const [prev, setPrev] = useState(value);
  if (value !== prev) {
    setPrev(value);
    setState(value);
  }
  return [state, setState] as const;
}

/** Refreshes counters and lists in the background, without holding the tap. */
function useBackgroundRefresh() {
  const router = useRouter();
  return () => window.setTimeout(() => router.refresh(), 0);
}

function useSave(leadId: string, field: EditableField) {
  const { slug } = usePanel();
  const refresh = useBackgroundRefresh();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const save = (raw: string, onSaved: (value: unknown) => void, onFail: () => void) =>
    start(async () => {
      const result = await updateLeadField(slug, leadId, field, raw);
      if (result.error) {
        setError(result.error);
        onFail();
      } else {
        setError(null);
        onSaved(result.value);
        refresh();
      }
    });
  return { pending, error, save };
}

export const moneyDisplay = (v: unknown) =>
  v === null || v === undefined || v === "" ? "" : formatMoney(v as number).replace(/ /g, " ");
export const phoneDisplay = (v: unknown) => (v ? formatPhone(String(v)) : "");

export function TextCell({
  lead,
  field,
  placeholder,
  display,
  className = "w-40",
}: {
  lead: Lead;
  field: "name" | "phone" | "sale_value";
  placeholder: string;
  display?: (value: unknown) => string;
  className?: string;
}) {
  const format = display ?? ((v: unknown) => (v === null || v === undefined ? "" : String(v)));
  const [saved, setSaved] = useSynced(format(lead[field]));
  const [value, setValue] = useSynced(saved);
  const { pending, error, save } = useSave(lead.id, field);

  const commit = () => {
    if (value.trim() === saved.trim()) return;
    save(
      value,
      (stored) => {
        const text = format(stored);
        setSaved(text);
        setValue(text);
      },
      () => setValue(saved),
    );
  };

  return (
    <div className="flex flex-col">
      <input
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setValue(saved);
        }}
        className={`${className} rounded border border-transparent bg-transparent px-1.5 py-1 text-base hover:border-zinc-300 md:text-sm focus:border-zinc-900 focus:bg-white focus:outline-none ${
          pending ? "opacity-60" : ""
        } ${field === "phone" && !value ? "border-dashed border-amber-300 bg-amber-50/60" : ""}`}
      />
      {error && <span className="px-1.5 text-xs text-red-700">{error}</span>}
    </div>
  );
}

/** Commercial notes reuse the existing tenant-scoped update endpoint. */
export function NotesCell({ lead }: { lead: Lead }) {
  const [saved, setSaved] = useSynced(lead.notes ?? "");
  const [value, setValue] = useSynced(saved);
  const { pending, error, save } = useSave(lead.id, "notes");
  return <label className="flex flex-col gap-1 text-xs text-zinc-600">
    Observações
    <textarea
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => {
        if (value.trim() !== saved.trim()) save(value, (stored) => {
          const next = String(stored ?? "");
          setSaved(next);
          setValue(next);
        }, () => setValue(saved));
      }}
      rows={2}
      placeholder="Anote o histórico comercial ou o próximo passo"
      className="w-full resize-y rounded-lg border border-zinc-200 bg-white p-2 text-sm focus:border-sky-600 focus:outline-none"
      disabled={pending}
    />
    {error && <span className="text-red-700">{error}</span>}
  </label>;
}

/** A column the admin added: free text the attendant fills in. */
export function FieldCell({ lead, field, label, className = "w-40" }: { lead: Lead; field: string; label: string; className?: string }) {
  const { slug } = usePanel();
  const refresh = useBackgroundRefresh();
  const current = lead.extra?.[field];
  const [saved, setSaved] = useSynced(current === null || current === undefined ? "" : String(current));
  const [value, setValue] = useSynced(saved);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const commit = () => {
    if (value.trim() === saved.trim()) return;
    start(async () => {
      const result = await updateLeadCustomField(slug, lead.id, field, value);
      if (result.error) {
        setError(result.error);
        setValue(saved);
      } else {
        setError(null);
        setSaved(result.value ?? "");
        setValue(result.value ?? "");
        refresh();
      }
    });
  };

  return (
    <div className="flex flex-col">
      <input
        value={value}
        placeholder="Preencher"
        aria-label={label}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setValue(saved);
        }}
        className={`${className} rounded border border-transparent bg-transparent px-1.5 py-1 text-base hover:border-zinc-300 md:text-sm focus:border-zinc-900 focus:bg-white focus:outline-none ${
          pending ? "opacity-60" : ""
        }`}
      />
      {error && <span className="px-1.5 text-xs text-red-700">{error}</span>}
    </div>
  );
}

function LostReasonDialog({ onCancel, onConfirm, pending, error }: { onCancel: () => void; onConfirm: (reason: string) => void; pending: boolean; error: string | null }) {
  const [choice, setChoice] = useState("");
  const [other, setOther] = useState("");
  const reason = choice === "Outro" ? other.trim() : choice;
  return (
    <BottomSheet title="Por que o lead foi perdido?" onClose={onCancel}>
      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-2">
          {[...LOST_REASONS, "Outro"].map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setChoice(r)}
              aria-pressed={choice === r}
              className={`min-h-11 rounded-md border px-3 py-2 text-left text-sm ${
                choice === r ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300 bg-white"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
        {choice === "Outro" && (
          <input autoFocus value={other} onChange={(e) => setOther(e.target.value)} placeholder="Qual motivo?" maxLength={200} className={inputClass} />
        )}
        <p className="text-xs text-zinc-500">O motivo aparece nas métricas e ajuda a entender o que melhorar.</p>
        {error && <p className="text-sm text-red-700">{error}</p>}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={onCancel} disabled={pending}>
            Cancelar
          </Button>
          <Button onClick={() => onConfirm(reason)} disabled={!reason || pending}>
            {pending ? "Salvando..." : "Marcar como perdido"}
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}

export function StatusCell({ lead }: { lead: Lead }) {
  const { slug, meta } = usePanel();
  const [status, setStatus] = useSynced<Status>(lead.status);
  const [reason, setReason] = useSynced(lead.lost_reason);
  const [asking, setAsking] = useState(false);
  const [confirming, setConfirming] = useState<"agendado" | "venda" | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const refresh = useBackgroundRefresh();

  const apply = (next: Status, lostReason?: string, saleValue?: string) => {
    const previous = status;
    setStatus(next);
    start(async () => {
      const result = await setLeadStatus(slug, lead.id, next, lostReason, saleValue);
      if (result.error) {
        setError(result.error);
        setStatus(previous);
      } else {
        setError(null);
        setAsking(false);
        setConfirming(null);
        setReason(result.lead?.lost_reason ?? null);
        refresh();
      }
    });
  };

  return (
    <div className="flex flex-col">
      <select
        aria-label="Status"
        value={status}
        onChange={(e) => {
          const next = e.target.value as Status;
          if (next === "perdido") setAsking(true);
          // Schedule and sale are always confirmed first: when they go to Meta they cannot be taken back there.
          else if (next === "agendado" || next === "venda") setConfirming(next);
          else apply(next);
        }}
        className={`rounded px-2 py-1.5 text-base font-medium md:py-1 md:text-sm ${STATUS_STYLE[status]} ${pending ? "opacity-70" : ""}`}
      >
        {Object.entries(STATUSES).map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
      {status === "perdido" && reason && <span className="px-1 pt-0.5 text-xs text-zinc-500">Motivo: {reason}</span>}
      {error && !asking && <span className="text-xs text-red-700">{error}</span>}
      {asking && (
        <LostReasonDialog
          pending={pending}
          error={error}
          onCancel={() => {
            setAsking(false);
            setError(null);
          }}
          onConfirm={(r) => apply("perdido", r)}
        />
      )}
      {confirming && (
        <MetaStatusDialog
          lead={lead}
          status={confirming}
          sends={confirming === "venda" ? meta.purchase : meta.schedule}
          pending={pending}
          error={error}
          onCancel={() => {
            setConfirming(null);
            setError(null);
          }}
          onConfirm={(value) => apply(confirming, undefined, value)}
        />
      )}
    </div>
  );
}

/** Asks before a schedule or sale, saying what goes to Meta; a sale also takes its value. */
function MetaStatusDialog({
  lead,
  status,
  sends,
  pending,
  error,
  onCancel,
  onConfirm,
}: {
  lead: Lead;
  status: "agendado" | "venda";
  /** Whether this client sends this status to Meta. */
  sends: boolean;
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (saleValue?: string) => void;
}) {
  const [value, setValue] = useState(lead.sale_value ? moneyDisplay(lead.sale_value) : "");
  const money = status === "venda" ? parseMoney(value) : null;
  const sale = status === "venda";
  return (
    <BottomSheet title={sale ? "Confirmar venda?" : "Confirmar agendamento?"} onClose={onCancel}>
      <div className="flex flex-col gap-3 text-sm">
        {sends ? (
          <>
            <p>
              <strong>{lead.name ?? lead.code}</strong> vai para <strong>{STATUSES[status]}</strong> e isso é enviado à Meta (conta de
              anúncios) como <strong>{sale ? "Compra (Purchase), com o valor da venda" : "Agendamento (Schedule)"}</strong>, junto com os
              dados que identificam a pessoa para a Meta (telefone, nome e clique do anúncio, criptografados).
            </p>
            <p className="rounded-md bg-amber-50 px-3 py-2 font-medium text-amber-900">
              Não tem volta: depois de enviado, o evento não pode ser desfeito na Meta, mesmo que o status ou o valor mudem aqui.
              Confira o lead e o valor antes de confirmar.
            </p>
          </>
        ) : (
          <p>
            <strong>{lead.name ?? lead.code}</strong> vai para <strong>{STATUSES[status]}</strong>. Este cliente não envia{" "}
            {sale ? "vendas" : "agendamentos"} à Meta: fica registrado só na planilha.
          </p>
        )}
        {sale && (
          <label className="flex flex-col gap-1">
            <span className="font-medium">Valor da venda (R$)</span>
            <input
              value={value}
              inputMode="decimal"
              placeholder="Ex.: 850.000,00"
              onChange={(e) => setValue(e.target.value)}
              className={inputClass}
              autoFocus
            />
            <span className="text-xs text-zinc-500">
              {money === "invalid"
                ? "Valor inválido."
                : money
                  ? `Vai como ${moneyDisplay(money)}.`
                  : sends
                    ? "Sem valor, a venda fica registrada aqui mas não é enviada à Meta."
                    : "Sem valor, a venda fica registrada sem valor."}
            </span>
          </label>
        )}
        {error && <p className="text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onCancel} disabled={pending}>
            Cancelar
          </Button>
          <Button onClick={() => onConfirm(sale ? value : undefined)} disabled={pending || money === "invalid"}>
            {pending ? "Salvando..." : sale ? "Confirmar venda" : "Confirmar agendamento"}
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}

/** Internal step of the client's process (never sent to Meta). */
export function StageCell({ lead, className = "w-40" }: { lead: Lead; className?: string }) {
  const { stages } = usePanel();
  const [value, setValue] = useSynced(lead.stage ?? "");
  const { pending, error, save } = useSave(lead.id, "stage");
  const options = value && !stages.includes(value) ? [...stages, value] : stages;
  return (
    <div className="flex flex-col">
      <select
        aria-label="Etapa"
        value={value}
        onChange={(e) => {
          const previous = value;
          setValue(e.target.value);
          save(e.target.value, (stored) => setValue((stored as string | null) ?? ""), () => setValue(previous));
        }}
        className={`${className} rounded border border-zinc-200 bg-white px-2 py-1.5 text-base md:py-1 md:text-sm ${value ? "" : "text-zinc-400"} ${pending ? "opacity-60" : ""}`}
      >
        <option value="">Sem etapa</option>
        {options.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
      {error && <span className="text-xs text-red-700">{error}</span>}
    </div>
  );
}

/** Good / medium / bad mark; the row takes the colour. */
export function ColorCell({ lead }: { lead: Lead }) {
  const [value, setValue] = useSynced<LeadColor | null>(lead.color);
  const { pending, error, save } = useSave(lead.id, "color");
  const pick = (next: LeadColor) => {
    const previous = value;
    const target = value === next ? null : next;
    setValue(target);
    save(target ?? "", (stored) => setValue(isColor(stored) ? stored : null), () => setValue(previous));
  };
  return (
    <div className="flex flex-col">
      <div className={`flex items-center gap-1 ${pending ? "opacity-60" : ""}`} role="group" aria-label="Qualidade do lead">
        {(Object.keys(COLORS) as LeadColor[]).map((c) => (
          <button
            key={c}
            type="button"
            title={COLORS[c].label}
            aria-label={COLORS[c].label}
            aria-pressed={value === c}
            onClick={() => pick(c)}
            className={`size-6 rounded-full border-2 md:size-5 ${COLORS[c].dot} ${value === c ? "border-zinc-900 ring-2 ring-white" : "border-transparent opacity-30 hover:opacity-70"}`}
          />
        ))}
      </div>
      {error && <span className="text-xs text-red-700">{error}</span>}
    </div>
  );
}

/** Next follow-up date; red when overdue. */
export function NextContactCell({ lead, className = "" }: { lead: Lead; className?: string }) {
  const [value, setValue] = useSynced(lead.next_contact_at);
  const { pending, error, save } = useSave(lead.id, "next_contact_at");
  const [editing, setEditing] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, []);
  const overdue = value && now !== null && new Date(value).getTime() < now;

  const commit = (local: string) => {
    setEditing(false);
    if (local === toLocalInput(value)) return;
    const previous = value;
    save(local, (stored) => setValue((stored as string | null) ?? null), () => setValue(previous));
  };

  const preset = (days: number, hour: number) => commit(localAt(days, hour));

  if (!editing) {
    return (
      <div className={`flex flex-col ${className}`}>
        <button
          type="button"
          onClick={() => setEditing(true)}
          disabled={pending}
          className={`min-h-9 rounded border px-2 py-1 text-left text-sm ${
            value
              ? overdue
                ? "border-red-200 bg-red-50 font-medium text-red-800"
                : "border-violet-200 bg-violet-50 text-violet-900"
              : "border-dashed border-zinc-300 text-zinc-500"
          }`}
        >
          {value ? `${overdue ? "Atrasado · " : ""}Retorno ${formatWhen(value)}` : "+ Agendar retorno"}
        </button>
        {error && <span className="text-xs text-red-700">{error}</span>}
      </div>
    );
  }
  return (
    <div className={`flex flex-col gap-1.5 rounded border border-zinc-300 bg-white p-2 ${className}`}>
      <div className="flex flex-wrap gap-1">
        {[
          ["Hoje 17h", 0, 17],
          ["Amanhã 9h", 1, 9],
          ["Em 3 dias", 3, 9],
          ["Em 7 dias", 7, 9],
        ].map(([label, days, hour]) => (
          <button
            key={label}
            type="button"
            onClick={() => preset(days as number, hour as number)}
            className="rounded-full border border-zinc-300 px-2.5 py-1 text-xs hover:bg-zinc-50"
          >
            {label}
          </button>
        ))}
      </div>
      <input
        type="datetime-local"
        defaultValue={toLocalInput(value)}
        aria-label="Data do retorno"
        onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
        onBlur={(e) => commit(e.target.value)}
        className="rounded border border-zinc-300 px-2 py-1 text-base md:text-sm"
      />
      <div className="flex justify-between text-xs">
        {value ? (
          <button type="button" className="text-red-700 hover:underline" onClick={() => commit("")}>
            Remover retorno
          </button>
        ) : (
          <span />
        )}
        <button type="button" className="text-zinc-600 hover:underline" onMouseDown={(e) => e.preventDefault()} onClick={() => setEditing(false)}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

/** Opens WhatsApp with a ready-made message and records the contact. */
export function WhatsAppButton({ lead, compact = false }: { lead: Lead; compact?: boolean }) {
  const { slug, company, templates } = usePanel();
  const [open, setOpen] = useState(false);
  const [, start] = useTransition();
  const refresh = useBackgroundRefresh();
  const digits = whatsappDigits(lead.phone);

  const send = (templateName: string, text: string | null) => {
    const url = `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
    window.open(url, "_blank", "noopener,noreferrer");
    setOpen(false);
    start(async () => {
      await logContact(slug, lead.id, templateName);
      refresh();
    });
  };

  if (!digits) {
    return (
      <span className={`text-xs text-amber-700 ${compact ? "" : "self-center"}`} title="Preencha o telefone para abrir o WhatsApp">
        Sem telefone
      </span>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`shrink-0 rounded-md bg-emerald-600 font-medium text-white transition hover:bg-emerald-700 active:scale-95 active:bg-emerald-800 ${
          compact ? "px-2 py-1 text-xs" : "min-h-10 px-3 py-2 text-sm"
        }`}
      >
        WhatsApp
      </button>
      {open && (
        <BottomSheet title={`Mensagem para ${lead.name?.split(/\s+/)[0] ?? lead.code}`} onClose={() => setOpen(false)}>
          <ul className="flex flex-col gap-2">
            {templates.map((t) => {
              const text = fillTemplate(t.body, { name: lead.name, company });
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => send(t.name, text)}
                    className="w-full rounded-md border border-zinc-200 p-3 text-left hover:border-emerald-600 hover:bg-emerald-50"
                  >
                    <div className="text-sm font-medium">{t.name}</div>
                    <div className="mt-1 line-clamp-3 text-sm text-zinc-600">{text}</div>
                  </button>
                </li>
              );
            })}
            <li>
              <button
                type="button"
                onClick={() => send("Sem mensagem pronta", null)}
                className="w-full rounded-md border border-dashed border-zinc-300 p-3 text-left text-sm text-zinc-700 hover:bg-zinc-50"
              >
                Abrir conversa sem mensagem
              </button>
            </li>
          </ul>
          <p className="mt-3 text-xs text-zinc-500">
            Ao abrir a conversa, o primeiro contato fica registrado e um lead novo passa para &quot;Em atendimento&quot;.
          </p>
        </BottomSheet>
      )}
    </>
  );
}

const ACTOR: Record<string, string> = { lp: "Landing Page", atendente: "Atendente", admin: "Administrador", sistema: "Sistema" };

function statusText(value: string | null) {
  if (!value) return "—";
  const [status, ...reason] = value.split(" · ");
  const label = STATUSES[status as Status] ?? status;
  return reason.length ? `${label} (${reason.join(" · ")})` : label;
}

export function describeHistory(h: HistoryEntry): string {
  switch (h.type) {
    case "created":
      return h.to ?? "Lead criado";
    case "click":
      return `Clicou de novo no WhatsApp (${h.to} cliques)`;
    case "status":
      return `Status: ${statusText(h.from)} → ${statusText(h.to)}`;
    case "phone":
      return h.to ? `Telefone: ${formatPhone(h.to)}` : "Telefone apagado";
    case "name":
      return h.to ? `Nome: ${h.to}` : "Nome apagado";
    case "note":
      return h.to ? `Observação: ${h.to}` : "Observação apagada";
    case "sale_value":
      return h.to ? `Valor da venda: ${formatMoney(h.to)}` : "Valor da venda apagado";
    case "next_contact":
      return h.to ? `Retorno agendado para ${formatDateTime(h.to)}` : "Retorno removido";
    case "message":
      return `WhatsApp aberto: ${h.to}`;
    case "meta":
      return `Meta: ${h.to}`;
    case "stage":
      return h.to ? `Etapa: ${h.to}` : "Etapa removida";
    case "color":
      return h.to && isColor(h.to) ? `Marcado como ${COLORS[h.to].label}` : "Marcação de cor removida";
    case "field":
      return h.to ? `${answerLabel(h.from ?? "")}: ${h.to}` : `${answerLabel(h.from ?? "")} apagado`;
    default:
      return h.type;
  }
}

/** Commercial events the lead fired on the landing page (pixel, GTM or LeadHub.track). */
export function EventChips({ events, max = 4 }: { events?: string[]; max?: number }) {
  if (!events || events.length === 0) return null;
  const shown = events.slice(0, max);
  return (
    <div className="flex flex-wrap gap-1" aria-label="Eventos na landing page">
      {shown.map((e) => (
        <span key={e} className="rounded-full bg-sky-500/10 px-2 py-0.5 text-xs font-medium text-sky-800">
          {eventLabel(e)}
        </span>
      ))}
      {events.length > max && <span className="px-1 text-xs text-zinc-500">+{events.length - max}</span>}
    </div>
  );
}

export function HistoryButton({ lead, className = "" }: { lead: Lead; className?: string }) {
  const { slug, isAdmin } = usePanel();
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [lpEvents, setLpEvents] = useState<LpEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const show = () => {
    setOpen(true);
    start(async () => {
      const result = await leadHistory(slug, lead.id);
      setHistory(result.history ?? null);
      setLpEvents(result.lpEvents ?? []);
      setError(result.error ?? null);
    });
  };

  return (
    <>
      <button type="button" onClick={show} className={`text-sm text-zinc-600 hover:underline ${className}`}>
        Histórico
      </button>
      {open && (
        <BottomSheet title={`Histórico · ${lead.code}`} onClose={() => setOpen(false)}>
          {lead.first_contact_at && (
            <p className="mb-3 rounded bg-zinc-50 px-3 py-2 text-sm">
              Primeiro contato em{" "}
              <strong>
                {formatMinutes((new Date(lead.first_contact_at).getTime() - new Date(lead.created_at).getTime()) / 60_000)}
              </strong>{" "}
              depois do clique.
            </p>
          )}
          {lpEvents.length > 0 && (
            <div className="mb-4">
              <h3 className="mb-1.5 text-xs font-medium uppercase tracking-wide text-zinc-500">Na landing page</h3>
              <ul className="flex flex-col gap-1 text-sm">
                {lpEvents.map((e, i) => (
                  <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span>
                      {eventLabel(e.event)}
                      {e.value !== null && e.value !== undefined && e.value !== "" && (
                        <span className="text-zinc-500"> · {formatMoney(Number(e.value))}</span>
                      )}
                    </span>
                    <span className="text-xs text-zinc-500">{formatDateTime(e.at)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {isAdmin && (
            <p className="mb-3 text-sm">
              <a href={`/w/${slug}/dados/${lead.id}`} className="font-medium underline">
                Exportar dados deste lead (pedido LGPD)
              </a>
              <span className="block text-xs text-zinc-500">Arquivo com tudo o que o Cadê o Lead guarda sobre a pessoa. Fica registrado.</span>
            </p>
          )}
          {pending && !history && <p className="text-sm text-zinc-500">Carregando...</p>}
          {error && <p className="text-sm text-red-700">{error}</p>}
          {history && (
            <ol className="relative flex flex-col gap-3 border-l border-zinc-200 pl-4">
              {[...history].reverse().map((h, i) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[21px] top-1.5 size-2.5 rounded-full border-2 border-white bg-zinc-400" />
                  <div className="text-sm">{describeHistory(h)}</div>
                  <div className="text-xs text-zinc-500">
                    {formatDateTime(h.at)} · {ACTOR[h.actor] ?? h.actor}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </BottomSheet>
      )}
    </>
  );
}
