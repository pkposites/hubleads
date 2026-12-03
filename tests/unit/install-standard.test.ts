import { describe, expect, it } from "vitest";
import { hostOf, standardChecks, type InstallOverview, type InstallPage } from "@/lib/install-standard";

const now = new Date("2026-12-03T12:00:00Z");
const page = (patch: Partial<InstallPage> = {}): InstallPage => ({
  id: "p1",
  name: "LP",
  domains: ["lp.com.br"],
  setup: { consent: "banner", script_host: "cadeolead.com.br" },
  setup_at: "2026-12-03T10:00:00Z",
  visits_30d: 100,
  last_visit_day: "2026-12-03",
  ...patch,
});
const client = (patch: Partial<InstallOverview> = {}): InstallOverview => ({
  id: "w1",
  name: "Cliente",
  meta: { configured: true, enabled: true, test: false, pixel_id: "123456" },
  pixels_seen: ["123456"],
  pages: [page()],
  team_devices: 1,
  meta_leads_30d: 12,
  ...patch,
});
const statusOf = (c: InstallOverview) => Object.fromEntries(standardChecks(c, "cadeolead.com.br", now).map((k) => [k.key, k.status]));

describe("installation standard", () => {
  it("a client set up the standard way passes every check", () => {
    expect(Object.values(statusOf(client()))).toEqual(Array(7).fill("ok"));
  });

  it("flags the old script address, no consent, Meta off or in test, and another pixel", () => {
    expect(statusOf(client({ pages: [page({ setup: { consent: "banner", script_host: "leadinghub.netlify.app" } })] })).script).toBe("fail");
    expect(statusOf(client({ pages: [page({ setup: { consent: "none", script_host: "cadeolead.com.br" } })] })).consent).toBe("fail");
    expect(statusOf(client({ meta: { configured: false, enabled: false, test: false, pixel_id: null } })).meta).toBe("fail");
    expect(statusOf(client({ meta: { configured: true, enabled: true, test: true, pixel_id: "123456" } })).meta).toBe("fail");
    expect(statusOf(client({ pixels_seen: ["123456", "999999"] })).pixel).toBe("fail");
  });

  it("does not require Meta from a client without Meta ads (only Google, for instance)", () => {
    const noMeta = { configured: false, enabled: false, test: false, pixel_id: null };
    expect(statusOf(client({ meta: noMeta, meta_leads_30d: 0, pixels_seen: [] }))).toMatchObject({ meta: "off", pixel: "off" });
    expect(statusOf(client({ meta: noMeta, meta_leads_30d: 3, pixels_seen: [] }))).toMatchObject({ meta: "fail", pixel: "pending" });
  });

  it("waits for data instead of failing when the page has not reported yet", () => {
    const s = statusOf(client({ pages: [page({ setup: null, setup_at: null })], pixels_seen: [] }));
    expect([s.script, s.consent, s.pixel]).toEqual(["pending", "pending", "pending"]);
  });

  it("flags a page without visits, an unused duplicate page and a team without notices", () => {
    expect(statusOf(client({ pages: [page({ last_visit_day: "2026-11-20" })] })).visits).toBe("fail");
    expect(statusOf(client({ pages: [page(), page({ id: "p2", name: "LP velha", visits_30d: 0, setup: null })] })).pages).toBe("fail");
    expect(statusOf(client({ team_devices: 0 })).devices).toBe("fail");
  });

  it("reads the host of the app address", () => {
    expect(hostOf("https://cadeolead.com.br")).toBe("cadeolead.com.br");
  });
});
