import Link from "next/link";
import { Badge, Card } from "@/components/ui";
import type { StandardCheck } from "@/lib/install-standard";

const MARK = { ok: "bg-emerald-500", fail: "bg-red-500", pending: "bg-zinc-300", off: "bg-zinc-200" } as const;

/** The client's installation against the standard every client follows. */
export function StandardCard({ workspaceId, checks }: { workspaceId: string; checks: StandardCheck[] }) {
  const failing = checks.filter((c) => c.status === "fail").length;
  return (
    <Card
      title="Padrão Cadê o Lead"
      actions={failing === 0 ? <Badge tone="good">No padrão</Badge> : <Badge tone="bad">{failing === 1 ? "1 ponto fora" : `${failing} pontos fora`}</Badge>}
    >
      <ul className="-m-4 divide-y divide-zinc-100">
        {checks.map((c) => (
          <li key={c.key} className="flex items-start gap-3 px-4 py-3">
            <span aria-hidden className={`mt-1.5 size-2.5 shrink-0 rounded-full ${MARK[c.status]}`} />
            <div className="min-w-0 flex-1">
              <p className="font-medium text-zinc-900">
                {c.label}
                {c.status === "pending" && <span className="ml-2 text-xs font-normal text-zinc-500">aguardando dados</span>}
                {c.status === "off" && <span className="ml-2 text-xs font-normal text-zinc-500">não se aplica</span>}
              </p>
              <p className="text-sm text-zinc-600">{c.detail}</p>
            </div>
            {c.status === "fail" && c.tab !== "visao" && (
              <Link href={`/admin/clientes/${workspaceId}?aba=${c.tab}`} className="shrink-0 text-sm font-medium text-zinc-900 hover:underline">
                Corrigir
              </Link>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Every client against the standard: which are in it and what is missing in the others. */
export function StandardOverview({ clients }: { clients: { id: string; name: string; checks: StandardCheck[] }[] }) {
  if (clients.length === 0) return null;
  const outside = clients
    .map((c) => ({ ...c, failing: c.checks.filter((k) => k.status === "fail") }))
    .filter((c) => c.failing.length > 0)
    .sort((a, b) => b.failing.length - a.failing.length);
  return (
    <Card
      title="Padrão de instalação"
      actions={<span className="text-sm text-zinc-600">{clients.length - outside.length} de {clients.length} clientes no padrão</span>}
    >
      {outside.length === 0 ? (
        <p className="text-sm text-zinc-600">Todos os clientes seguem o padrão.</p>
      ) : (
        <ul className="-m-4 divide-y divide-zinc-100">
          {outside.map((c) => (
            <li key={c.id} className="flex flex-col gap-1.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <Link href={`/admin/clientes/${c.id}`} className="font-medium text-zinc-900 hover:underline">
                {c.name}
              </Link>
              <span className="flex flex-wrap gap-1.5">
                {c.failing.map((k) => (
                  <Badge key={k.key} tone={k.key === "devices" || k.key === "pages" ? "warn" : "bad"}>
                    {k.label}
                  </Badge>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
