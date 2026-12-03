/**
 * The installation standard of Cadê o Lead: the same checks for every client,
 * so no client works differently from the others.
 */

export interface InstallPage {
  id: string;
  name: string;
  domains: string[];
  /** Reported by the script with each counted visit. */
  setup: { consent?: string; script_host?: string } | null;
  setup_at: string | null;
  visits_30d: number;
  last_visit_day: string | null;
}

export interface InstallOverview {
  id: string;
  name: string;
  meta: { configured: boolean; enabled: boolean; test: boolean; pixel_id: string | null };
  /** Pixel ids the landing pages fired in the last 30 days. */
  pixels_seen: string[];
  pages: InstallPage[];
  team_devices: number;
  /** Leads of Meta ads in the last 30 days: Meta is required only with them. */
  meta_leads_30d: number;
}

/** off: not needed for this client (e.g. Meta for a client without Meta ads). */
export type CheckStatus = "ok" | "fail" | "pending" | "off";

export interface StandardCheck {
  key: "script" | "consent" | "meta" | "pixel" | "visits" | "pages" | "devices";
  label: string;
  status: CheckStatus;
  detail: string;
  /** Where to fix it in the client's page (tab). */
  tab: "fontes" | "conversoes" | "acessos" | "visao";
}

const DAY = 86_400_000;

/** Pages in use: visited in the last 30 days (all of them when none is). */
function activePages(client: InstallOverview) {
  const used = client.pages.filter((p) => p.visits_30d > 0);
  return used.length > 0 ? used : client.pages;
}

export function standardChecks(client: InstallOverview, appHost: string, now = new Date()): StandardCheck[] {
  const pages = activePages(client);
  const reported = pages.filter((p) => p.setup);
  const checks: StandardCheck[] = [];

  const oldScript = reported.filter((p) => p.setup?.script_host && p.setup.script_host !== appHost);
  checks.push({
    key: "script",
    label: "Script carregado do endereço atual",
    status: reported.length === 0 ? "pending" : oldScript.length > 0 ? "fail" : "ok",
    detail:
      reported.length === 0
        ? "Aguardando a próxima visita da LP para conferir."
        : oldScript.length > 0
          ? `${oldScript.map((p) => p.name).join(", ")} carrega o script de ${oldScript[0].setup?.script_host}. Troque por ${appHost} (gere o código de novo na página do cliente).`
          : `Carregado de ${appHost}.`,
    tab: "fontes",
  });

  const noConsent = reported.filter((p) => p.setup?.consent === "none");
  checks.push({
    key: "consent",
    label: "Consentimento de cookies (LGPD)",
    status: reported.length === 0 ? "pending" : noConsent.length > 0 ? "fail" : "ok",
    detail:
      reported.length === 0
        ? "Aguardando a próxima visita da LP para conferir."
        : noConsent.length > 0
          ? `${noConsent.map((p) => p.name).join(", ")} não pede consentimento: use o código com data-consent="banner".`
          : "A LP pede o consentimento antes de guardar dados.",
    tab: "fontes",
  });

  const metaOk = client.meta.configured && client.meta.enabled && !client.meta.test;
  // Only clients with Meta ads need it (a client only on Google is in the standard without it).
  const metaNeeded = client.meta.configured || client.meta_leads_30d > 0;
  checks.push({
    key: "meta",
    label: "Retorno para a Meta ligado",
    status: metaOk ? "ok" : metaNeeded ? "fail" : "off",
    detail: !metaNeeded
      ? "Não precisa agora: nenhum lead de anúncio da Meta nos últimos 30 dias."
      : !client.meta.configured
        ? `Sem pixel e token: ${client.meta_leads_30d} leads de anúncio da Meta em 30 dias, mas agendamentos e vendas não voltam para a Meta.`
        : !client.meta.enabled
        ? "Configurado, mas o envio está desligado."
        : client.meta.test
          ? "Código de teste ligado: os eventos não contam para as campanhas. Apague o código."
          : `Pixel ${client.meta.pixel_id}.`,
    tab: "conversoes",
  });

  const seen = client.pixels_seen;
  const registered = client.meta.pixel_id;
  const otherPixel = registered ? seen.filter((p) => p !== registered) : [];
  checks.push({
    key: "pixel",
    label: "Pixel da LP igual ao cadastrado",
    status: !registered ? (metaNeeded ? "pending" : "off") : seen.length === 0 ? "pending" : seen.includes(registered) && otherPixel.length === 0 ? "ok" : "fail",
    detail: !registered
      ? metaNeeded
        ? "Cadastre o pixel da Meta para conferir."
        : "Não precisa agora: sem anúncios da Meta."
      : seen.length === 0
        ? "Ainda não vimos o pixel disparar na LP (aparece depois que um visitante aceita os cookies)."
        : seen.includes(registered) && otherPixel.length === 0
          ? `A LP usa o pixel ${registered}.`
          : `A LP dispara o pixel ${otherPixel.join(", ")}, diferente do cadastrado (${registered}): cliques e vendas vão para conjuntos de dados diferentes.`,
    tab: "conversoes",
  });

  const lastVisit = client.pages
    .map((p) => p.last_visit_day)
    .filter((d): d is string => Boolean(d))
    .sort()
    .at(-1);
  const recent = lastVisit ? now.getTime() - new Date(`${lastVisit}T23:59:59Z`).getTime() <= 2 * DAY : false;
  checks.push({
    key: "visits",
    label: "LP recebendo visitas",
    status: recent ? "ok" : "fail",
    detail: recent
      ? `Última visita em ${lastVisit!.split("-").reverse().join("/")}.`
      : lastVisit
        ? `Nenhuma visita desde ${lastVisit.split("-").reverse().join("/")}: confira a campanha e se o código continua na LP.`
        : "Nenhuma visita registrada: cole o código no <head> da LP.",
    tab: "fontes",
  });

  const unused = client.pages.filter((p) => p.visits_30d === 0 && pages.some((a) => a.id !== p.id && a.visits_30d > 0));
  checks.push({
    key: "pages",
    label: "Sem páginas duplicadas sem uso",
    status: unused.length > 0 ? "fail" : "ok",
    detail:
      unused.length > 0
        ? `${unused.map((p) => p.name).join(", ")} não recebe nada há 30 dias: apague para não confundir.`
        : "Todas as páginas cadastradas estão em uso.",
    tab: "fontes",
  });

  checks.push({
    key: "devices",
    label: "Equipe recebendo avisos de lead",
    status: client.team_devices > 0 ? "ok" : "fail",
    detail:
      client.team_devices > 0
        ? `${client.team_devices} ${client.team_devices === 1 ? "aparelho" : "aparelhos"} da equipe com aviso ativo.`
        : "Nenhum aparelho da equipe ativou os avisos: o atendente abre a planilha no celular e toca no sino.",
    tab: "acessos",
  });

  return checks;
}

/** Host of the app address (where the script must be loaded from). */
export const hostOf = (origin: string) => {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
};
