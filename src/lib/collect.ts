import { createHash } from "node:crypto";
import { z } from "zod";
import { classifyChannel } from "@/lib/attribution";
import { isNoiseEvent } from "@/lib/lp-events";
import { normalizePhone } from "@/lib/normalize";

// POST /api/collect: events sent by public/tracker.js. Kept free of Next.js
// and the database client so it can be tested with plain Requests.

const MAX_BODY_BYTES = 16 * 1024;

const text = (max: number) => z.string().max(max).optional().nullable();

const eventSchema = z.object({
  key: z.string().min(1).max(100),
  type: z.string().regex(/^[a-z0-9_.:-]{1,40}$/i),
  visitor_id: z.string().regex(/^[a-z0-9_-]{6,64}$/i),
  url: text(2000),
  title: text(300),
  name: text(120),
  phone: text(40),
  code: z.string().regex(/^[2-9A-HJ-NP-Z]{4,8}$/i).optional().nullable(),
  attribution: z.record(z.string(), z.unknown()).optional().nullable(),
  url_params: z.record(z.string(), z.unknown()).optional().nullable(),
  data: z.record(z.string(), z.unknown()).optional().nullable(),
  // false: the visitor refused tracking (LGPD); only the typed contact is kept.
  consent: z.boolean().optional().nullable(),
  // Without consent: the ad click id from the address and the page, for the
  // measurement without cookies (checked again below).
  minimal: z.object({ fbc: text(600), landing_url: text(2000) }).optional().nullable(),
  // false: the page opted out of the measurement without cookies (data-minimal="false"):
  // without consent no ad click id nor address parameters are kept.
  ad_ids: z.literal(false).optional().nullable(),
  // Visits only: how the page installed the script (checked against the standard).
  setup: z.object({ consent: z.enum(["banner", "required", "none"]).optional().nullable() }).optional().nullable(),
});

const FBC_RE = /^fb\.1\.\d{10,16}\.[A-Za-z0-9_-]{4,500}$/;

/** The page address without query or fragment (no ad click ids, no campaign parameters). */
export function pageWithoutParams(url: string | null | undefined): string | undefined {
  try {
    const u = new URL(url ?? "");
    return u.protocol === "https:" || u.protocol === "http:" ? `${u.origin}${u.pathname}`.slice(0, 2000) : undefined;
  } catch {
    return undefined;
  }
}

/** The measurement without cookies keeps only a valid fbc and the page address without parameters. */
export function minimalAttribution(minimal: { fbc?: string | null; landing_url?: string | null } | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (minimal?.fbc && FBC_RE.test(minimal.fbc)) out.fbc = minimal.fbc;
  try {
    const url = new URL(minimal?.landing_url ?? "");
    if (url.protocol === "https:" || url.protocol === "http:") out.landing_url = `${url.origin}${url.pathname}`.slice(0, 2000);
  } catch {
    // no page address
  }
  return out;
}

const ATTRIBUTION_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "gclid",
  "gbraid",
  "wbraid",
  "fbclid",
  "ttclid",
  "msclkid",
  "campaign_id",
  "adset_id",
  "ad_id",
  "utm_id",
  "campaign_name",
  "adset_name",
  "ad_name",
  "placement",
  "site_source_name",
  "fbc",
  "fbp",
  "landing_url",
  "referrer",
  "first_seen_at",
] as const;

/**
 * Answers sent by the page (quiz, form steps): flat key -> short value, so they
 * can become spreadsheet columns. Anything nested or oversized is dropped.
 */
export function cleanAnswers(data: Record<string, unknown> | null | undefined): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  let count = 0;
  for (const [rawKey, value] of Object.entries(data ?? {})) {
    if (count >= 40) break;
    const key = rawKey.trim().slice(0, 60);
    if (!key) continue;
    let clean: string | number | boolean | undefined;
    if (typeof value === "string") clean = value.trim().slice(0, 500);
    else if (typeof value === "number" && Number.isFinite(value)) clean = value;
    else if (typeof value === "boolean") clean = value;
    else if (Array.isArray(value)) clean = value.filter((v) => typeof v === "string" || typeof v === "number").join(", ").slice(0, 500);
    if (clean === undefined || clean === "") continue;
    out[key] = clean;
    count++;
  }
  return out;
}

export interface CollectDeps {
  /** client: keyed hash of the visitor's IP (see clientKey), for the sending limits. */
  collect(key: string, originHost: string | null, event: Record<string, unknown>, client: string): Promise<Record<string, unknown>>;
  pageConfig(key: string): Promise<{ whatsapp_code: boolean } | null>;
  log(entry: Record<string, unknown>): void;
  /** Runs after the response when a click created a new row (notifications; Lead to Meta without cookies). */
  onNewLead?(leadId: string, info: { consent: boolean | null }): void;
  /** Anonymous visit counter; visitor: hash of IP + browser (once a day per person). */
  countVisit?(key: string, originHost: string | null, visitor: string, dims: VisitDims, client: string): Promise<{ limited?: boolean } | null>;
  /**
   * Page view of a visitor without cookies, sent to Meta when the client allows
   * it. Nothing is stored. sent: whether Meta accepted it.
   */
  metaView?(
    key: string,
    originHost: string | null,
    view: { fbc?: string; url?: string; ip: string; userAgent: string },
    client: string,
  ): Promise<{ sent?: boolean; limited?: boolean } | null>;
  /** Keyed hash of the visitor's IP; the IP itself is never sent to the database. */
  clientKey(ip: string | undefined): string;
  /**
   * A send was refused because the site's address is not among the page's
   * domains: records it (after the response) so the panel can warn. lead: a
   * WhatsApp click or a form, i.e. a contact lost.
   */
  noteRefused?(key: string, originHost: string, lead: boolean): void;
  /** How the page's script is installed: consent mode and the address it was loaded from (after the response). */
  noteSetup?(key: string, setup: { consent: string | null; script_host: string }): void;
}

export interface VisitDims {
  channel: string;
  campaign: string;
  adset: string;
  ad: string;
  device: string;
}

// Crawlers and headless browsers are not visitors (link previews do not run
// the script at all).
const BOT_RE = /bot|crawl|spider|slurp|facebookexternalhit|facebookcatalog|meta-externalagent|headless|lighthouse|pingdom|python|curl|wget|axios|node-fetch|go-http/i;

const dim = (value: unknown, max = 200) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/**
 * Where an anonymous visit came from, from what the tracker read in the
 * address (campaign names, whether a click id was present, the referring site).
 */
export function visitDims(attribution: Record<string, unknown> | null | undefined, userAgent: string | null): VisitDims {
  const a = attribution ?? {};
  const signals: Record<string, string> = {};
  for (const key of ["utm_source", "utm_medium", "gclid", "gbraid", "wbraid", "fbclid", "ttclid", "msclkid", "referrer", "landing_url"]) {
    const value = dim(a[key], 500);
    if (value) signals[key] = value;
  }
  return {
    channel: classifyChannel({ ...signals, landing_page_url: signals.landing_url }),
    campaign: dim(a.campaign_name) || dim(a.utm_campaign),
    adset: dim(a.adset_name) || dim(a.utm_term),
    ad: dim(a.ad_name) || dim(a.utm_content),
    device: deviceFrom(userAgent),
  };
}

export const COLLECT_CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...COLLECT_CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export function deviceFrom(userAgent: string | null): string {
  const ua = userAgent ?? "";
  if (/iPad|Tablet/i.test(ua)) return "tablet";
  if (/Mobi|Android|iPhone|iPod/i.test(ua)) return "mobile";
  return ua ? "desktop" : "desconhecido";
}

/** Visitor IP as seen by the host (Netlify, Vercel or a generic proxy). */
export function clientIp(request: Request): string | undefined {
  const direct = request.headers.get("x-nf-client-connection-ip") ?? request.headers.get("x-real-ip");
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0];
  const ip = (direct ?? forwarded)?.trim();
  return ip && /^[0-9a-f:.]{3,45}$/i.test(ip) ? ip : undefined;
}

function originHost(request: Request): string | null {
  for (const header of ["origin", "referer"]) {
    const value = request.headers.get(header);
    if (!value || value === "null") continue;
    try {
      return new URL(value).hostname.toLowerCase();
    } catch {
      // ignore malformed header
    }
  }
  return null;
}

/** GET /api/collect?key=...: the page settings the tracker needs. */
export async function handleConfig(request: Request, deps: CollectDeps): Promise<Response> {
  const key = new URL(request.url).searchParams.get("key");
  if (!key) return json(400, { error: "key is required" });
  const config = await deps.pageConfig(key).catch(() => null);
  return config ? json(200, config) : json(404, { error: "unknown key" });
}

export async function handleCollect(request: Request, deps: CollectDeps): Promise<Response> {
  const started = Date.now();
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return json(413, { error: "too large" });

  let parsed;
  try {
    parsed = eventSchema.safeParse(JSON.parse(raw));
  } catch {
    return json(400, { error: "invalid json" });
  }
  if (!parsed.success) return json(400, { error: "invalid event" });

  const event = parsed.data;
  if (event.type === "visit") return handleVisit(request, event.key, event.attribution, deps, started, event.setup?.consent ?? null);
  if (event.type === "meta_view") return handleMetaView(request, event.key, event.minimal, deps, started);
  const refused = event.consent === false;
  if (event.type === "lp_event") {
    const name = typeof event.data?.event === "string" ? event.data.event : "";
    // Views, scrolls and the like carry no commercial meaning: not stored.
    if (!name.trim() || isNoiseEvent(name)) return json(200, { ok: true, ignored: true });
  }
  // Without consent only the measurement without cookies (fbc and the page);
  // the database drops even that when the client did not turn it on.
  // Page opted out (data-minimal="false"): nothing of the ad click without consent,
  // even if the event still carries it.
  const noAdIds = refused && event.ad_ids === false;
  const attribution: Record<string, string> = refused && !noAdIds ? minimalAttribution(event.minimal) : {};
  for (const key of refused ? [] : ATTRIBUTION_KEYS) {
    const value = event.attribution?.[key];
    if (typeof value === "string" && value.trim()) attribution[key] = value.trim().slice(0, 2000);
  }

  const channel = refused ? "sem_consentimento" : classifyChannel({ ...attribution, landing_page_url: attribution.landing_url });
  const ip = clientIp(request);
  const device = deviceFrom(request.headers.get("user-agent"));
  const host = originHost(request);

  try {
    const result = await deps.collect(event.key, host, {
      type: event.type,
      visitor_id: event.visitor_id,
      url: noAdIds ? pageWithoutParams(event.url) : event.url,
      title: event.title,
      name: event.name?.trim() || undefined,
      // E.164 when valid (so the same number always matches); otherwise the
      // digits as typed, for the attendant to check.
      phone: event.phone?.trim() ? (normalizePhone(event.phone) ?? event.phone.replace(/[^\d+]/g, "").slice(0, 20)) || undefined : undefined,
      code: event.code?.toUpperCase(),
      channel,
      device,
      attribution,
      url_params: refused ? {} : cleanAnswers(event.url_params),
      // Kept for Meta's Conversions API (client_ip_address / client_user_agent);
      // without consent the database keeps them only for the measurement without cookies.
      ip_address: noAdIds ? undefined : ip,
      user_agent: noAdIds ? undefined : request.headers.get("user-agent")?.slice(0, 500) || undefined,
      consent: event.consent ?? undefined,
      data: cleanAnswers(event.data),
    }, deps.clientKey(ip));
    if (result.limited === true) {
      deps.log({ route: "POST /api/collect", type: event.type, status: 429 });
      return json(429, { error: "too many requests" });
    }
    // Logs never carry names, codes or URLs (§15.2).
    deps.log({ route: "POST /api/collect", type: event.type, status: 200, channel, latency_ms: Date.now() - started });
    if (result.new_lead === true && typeof result.lead_id === "string") deps.onNewLead?.(result.lead_id, { consent: event.consent ?? null });
    return json(200, { ok: true, code: result.code ?? null });
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    const status = code === "LH401" ? 401 : code === "LH403" ? 403 : code === "22023" ? 400 : 500;
    deps.log({ route: "POST /api/collect", type: event.type, status, error_code: code ?? "unknown" });
    if (code === "LH403" && host) deps.noteRefused?.(event.key, host, event.type === "whatsapp_click" || event.type === "form_submit");
    return json(status, { error: status === 500 ? "internal error" : code });
  }
}

/** Page view without cookies: goes to Meta (when the client allows) and is not stored. */
async function handleMetaView(
  request: Request,
  key: string,
  minimal: { fbc?: string | null; landing_url?: string | null } | null | undefined,
  deps: CollectDeps,
  started: number,
): Promise<Response> {
  const userAgent = request.headers.get("user-agent");
  const ip = clientIp(request);
  if (!deps.metaView || !ip || !userAgent || BOT_RE.test(userAgent)) return json(200, { ok: true, ignored: true });
  const clean = minimalAttribution(minimal);
  // Without the ad click id Meta gets only IP and browser: it cannot tie the
  // view to an ad and flags the event as missing customer data.
  if (!clean.fbc) return json(200, { ok: true, ignored: true });
  try {
    const result = await deps.metaView(key, originHost(request), { fbc: clean.fbc, url: clean.landing_url, ip, userAgent: userAgent.slice(0, 500) }, deps.clientKey(ip));
    if (result?.limited === true) {
      deps.log({ route: "POST /api/collect", type: "meta_view", status: 429 });
      return json(429, { error: "too many requests" });
    }
    deps.log({ route: "POST /api/collect", type: "meta_view", status: 200, sent: result?.sent === true, latency_ms: Date.now() - started });
    return json(200, { ok: true });
  } catch (error) {
    deps.log({ route: "POST /api/collect", type: "meta_view", status: 500, error_code: (error as { code?: string } | null)?.code ?? "unknown" });
    return json(500, { error: "internal error" });
  }
}

/**
 * Anonymous visit (every page load, with or without consent): counts people
 * once a day without identifiers. IP and browser are hashed here and never
 * stored; the database salts the hash again with a salt deleted after two days.
 */
async function handleVisit(
  request: Request,
  key: string,
  attribution: Record<string, unknown> | null | undefined,
  deps: CollectDeps,
  started: number,
  consentMode: string | null = null,
): Promise<Response> {
  const userAgent = request.headers.get("user-agent");
  const ip = clientIp(request);
  if (!deps.countVisit || !ip || !userAgent || BOT_RE.test(userAgent)) return json(200, { ok: true, ignored: true });
  const visitor = createHash("sha256").update(`${ip}|${userAgent}`).digest("hex");
  const dims = visitDims(attribution, userAgent);
  try {
    const result = await deps.countVisit(key, originHost(request), visitor, dims, deps.clientKey(ip));
    if (result?.limited === true) {
      deps.log({ route: "POST /api/collect", type: "visit", status: 429 });
      return json(429, { error: "too many requests" });
    }
    deps.log({ route: "POST /api/collect", type: "visit", status: 200, channel: dims.channel, latency_ms: Date.now() - started });
    // The script posts to the address it was loaded from: that is this request's host.
    deps.noteSetup?.(key, { consent: consentMode, script_host: new URL(request.url).host });
    return json(200, { ok: true });
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    const status = code === "LH401" ? 401 : code === "LH403" ? 403 : code === "22023" ? 400 : 500;
    deps.log({ route: "POST /api/collect", type: "visit", status, error_code: code ?? "unknown" });
    const host = originHost(request);
    if (code === "LH403" && host) deps.noteRefused?.(key, host, false);
    return json(status, { error: status === 500 ? "internal error" : code });
  }
}
