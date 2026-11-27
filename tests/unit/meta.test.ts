import { describe, expect, it, vi } from "vitest";
import { dueEvents, minimalPageView, normalizeMetaPhone, normalizeName, sendMetaEvent, sha256, type MetaConfig, type MetaLead } from "@/lib/meta";

const config: MetaConfig = {
  pixel_id: "123456789",
  access_token: "EAAsecret",
  test_event_code: null,
  send_schedule: true,
  send_purchase: true,
};

const lead = (patch: Partial<MetaLead> = {}): MetaLead => ({
  id: "lead-1",
  workspace_id: "ws-1",
  visitor_id: "vid123",
  status: "agendado",
  name: "  Letícia  Souza ",
  phone: "+5511912345678",
  sale_value: null,
  fbc: "fb.1.1.IwAR",
  fbp: "fb.1.1.99",
  ip_address: "200.100.50.25",
  user_agent: "Mozilla/5.0 (iPhone)",
  landing_url: "https://clinica.com.br/lp",
  ...patch,
});

describe("Meta conversions", () => {
  it("normalizes names and phones the way Meta hashes them", () => {
    expect(normalizeName("Letícia")).toBe("leticia");
    expect(normalizeMetaPhone("+55 (11) 91234-5678")).toBe("5511912345678");
    expect(normalizeMetaPhone("11912345678")).toBe("5511912345678");
    expect(normalizeMetaPhone("123")).toBeNull();
  });

  it("sends Schedule once for a booked lead, with hashed contact and click ids", () => {
    const now = new Date("2026-09-25T12:00:00Z");
    const [event] = dueEvents(lead(), config, [], now);
    expect(event).toMatchObject({
      event_name: "Schedule",
      event_id: "lead-1.Schedule",
      event_time: now.getTime() / 1000,
      action_source: "website",
      event_source_url: "https://clinica.com.br/lp",
    });
    expect(event.user_data).toEqual({
      country: [sha256("br")],
      ph: [sha256("5511912345678")],
      fn: [sha256("leticia")],
      ln: [sha256("souza")],
      external_id: [sha256("vid123")],
      client_ip_address: "200.100.50.25",
      client_user_agent: "Mozilla/5.0 (iPhone)",
      fbc: "fb.1.1.IwAR",
      fbp: "fb.1.1.99",
    });
    expect(dueEvents(lead(), config, ["Schedule"])).toEqual([]);
    expect(dueEvents(lead(), { ...config, send_schedule: false }, [])).toEqual([]);
  });

  it("a lead typed in by hand (name and phone only) goes with the phone, the name and its own id", () => {
    const now = new Date("2026-11-27T16:25:33Z");
    const manual = lead({
      id: "lead-manual",
      source: "manual",
      visitor_id: null,
      name: "Djan",
      phone: "+5511912345678",
      fbc: null,
      fbp: null,
      ip_address: null,
      user_agent: null,
      landing_url: null,
      status: "venda",
      sale_value: "17000.00",
    });
    const [event] = dueEvents(manual, config, [], now, "2026-11-27T16:25:33Z");
    expect(event).toEqual({
      event_name: "Purchase",
      event_time: Date.parse("2026-11-27T16:25:33Z") / 1000,
      event_id: "lead-manual.Purchase",
      action_source: "chat",
      user_data: {
        country: [sha256("br")],
        ph: [sha256("5511912345678")],
        fn: [sha256("djan")],
        external_id: [sha256("lead-manual")],
      },
      custom_data: { currency: "BRL", value: 17000 },
    });
    // Sent once per lead: marking the sale again does not repeat it.
    expect(dueEvents(manual, config, ["Purchase"], now, "2026-11-27T16:25:33Z")).toEqual([]);
  });

  it("ties a delayed booking or sale of a landing page lead to the Lead of the click", () => {
    const now = new Date("2026-11-27T12:00:00Z");
    const clicked = "2026-11-20T10:00:00Z";
    // Accepted cookies: the page's pixel sent the Lead, so only its name and time.
    const [sale] = dueEvents(lead({ status: "venda", sale_value: 900, created_at: clicked }), config, [], now);
    expect(sale.original_event_data).toEqual({ event_name: "Lead", event_time: Date.parse(clicked) / 1000 });
    // Without cookies Lead Hub sent the Lead itself: its event_id goes too.
    const [minimalSale] = dueEvents(
      lead({ tracking_consent: false, status: "venda", sale_value: 900, created_at: clicked }),
      { ...config, minimal_tracking: true },
      ["Lead"],
      now,
    );
    expect(minimalSale.original_event_data).toEqual({ event_name: "Lead", event_time: Date.parse(clicked) / 1000, event_id: "lead-1.Lead" });
    // A lead typed in by hand had no click to point to; the Lead itself never carries it.
    const [manual] = dueEvents(lead({ landing_url: null, status: "venda", sale_value: 900, created_at: clicked }), config, [], now);
    expect(manual).not.toHaveProperty("original_event_data");
    const fresh = dueEvents(lead({ tracking_consent: false, status: "novo", created_at: "2026-11-27T11:00:00Z" }), { ...config, minimal_tracking: true }, [], now);
    expect(fresh[0]).not.toHaveProperty("original_event_data");
  });

  it("adds the e-mail when the lead has one", () => {
    const [event] = dueEvents(lead({ email: " Maria@Clinica.com " }), config, []);
    expect(event.user_data.em).toEqual([sha256("maria@clinica.com")]);
  });

  it("sends Purchase only when the sale has a value", () => {
    expect(dueEvents(lead({ status: "venda" }), config, [])).toEqual([]);
    const [event] = dueEvents(lead({ status: "venda", sale_value: "18000.50" }), config, []);
    expect(event).toMatchObject({ event_name: "Purchase", custom_data: { currency: "BRL", value: 18000.5 } });
    expect(dueEvents(lead({ status: "perdido", sale_value: 10 }), config, [])).toEqual([]);
  });

  it("sends nothing for visitors who refused tracking when the measurement without cookies is off", () => {
    expect(dueEvents(lead({ tracking_consent: false }), config, [])).toEqual([]);
    expect(dueEvents(lead({ tracking_consent: false }), { ...config, minimal_tracking: false }, [])).toEqual([]);
    expect(dueEvents(lead({ tracking_consent: true }), config, [])).toHaveLength(1);
  });

  it("sends the minimum for visitors without cookies: Lead from the page, then Schedule, without contact or ids", () => {
    const now = new Date("2026-10-03T12:00:00Z");
    const minimalConfig = { ...config, minimal_tracking: true };
    const fresh = lead({ tracking_consent: false, status: "novo", created_at: "2026-10-03T11:00:00Z" });
    const [leadEvent] = dueEvents(fresh, minimalConfig, [], now);
    expect(leadEvent).toEqual({
      event_name: "Lead",
      event_time: Date.parse("2026-10-03T11:00:00Z") / 1000,
      event_id: "lead-1.Lead",
      action_source: "website",
      event_source_url: "https://clinica.com.br/lp",
      user_data: { client_ip_address: "200.100.50.25", client_user_agent: "Mozilla/5.0 (iPhone)", fbc: "fb.1.1.IwAR" },
    });
    expect(dueEvents(fresh, minimalConfig, ["Lead"], now)).toEqual([]);

    const booked = dueEvents(lead({ tracking_consent: false, created_at: "2026-10-03T11:00:00Z" }), minimalConfig, ["Lead"], now);
    expect(booked).toHaveLength(1);
    expect(booked[0]).toMatchObject({ event_name: "Schedule", action_source: "website", event_source_url: "https://clinica.com.br/lp" });
    expect(Object.keys(booked[0].user_data).sort()).toEqual(["client_ip_address", "client_user_agent", "fbc"]);
    // Visitors who accepted: the page's pixel sends the Lead, not Lead Hub.
    expect(dueEvents(lead({ tracking_consent: true, status: "novo", created_at: "2026-10-03T11:00:00Z" }), minimalConfig, [], now)).toEqual([]);
  });

  it("uses the time the lead was booked, and stops after 7 days", () => {
    const now = new Date("2026-09-25T12:00:00Z");
    const [event] = dueEvents(lead(), config, [], now, "2026-09-24T15:30:00Z");
    expect(event.event_time).toBe(Date.parse("2026-09-24T15:30:00Z") / 1000);
    expect(dueEvents(lead(), config, [], now, "2026-09-17T11:00:00Z")).toEqual([]);
    // A clock slightly ahead never produces a future event.
    expect(dueEvents(lead(), config, [], now, "2026-09-25T12:00:30Z")[0].event_time).toBe(now.getTime() / 1000);
  });

  it("reports conversions of leads without a page as happening in the conversation, keeping the click ids", () => {
    const [event] = dueEvents(lead({ user_agent: null, landing_url: null }), config, []);
    expect(event.action_source).toBe("chat");
    expect(event).not.toHaveProperty("event_source_url");
    expect(event.user_data).toMatchObject({ fbc: "fb.1.1.IwAR", fbp: "fb.1.1.99" });
  });

  it("reports booking and sale of a landing page lead as website events, so website campaigns get the credit", () => {
    const [event] = dueEvents(lead({ status: "venda", sale_value: 900 }), config, []);
    expect(event).toMatchObject({ event_name: "Purchase", action_source: "website", event_source_url: "https://clinica.com.br/lp" });
  });

  it("sends nothing for visitors without cookies who did not come from an ad click", () => {
    const now = new Date("2026-10-03T12:00:00Z");
    const minimalConfig = { ...config, minimal_tracking: true };
    expect(dueEvents(lead({ tracking_consent: false, fbc: null, created_at: "2026-10-03T11:00:00Z" }), minimalConfig, [], now)).toEqual([]);
    expect(dueEvents(lead({ tracking_consent: false, fbc: null, status: "venda", sale_value: 900 }), minimalConfig, ["Lead"], now)).toEqual([]);
  });

  it("posts to the Graph API with the test code and hides the token in the response", async () => {
    const fetchImpl = vi.fn(async () => new Response('{"events_received":1,"echo":"EAAsecret"}', { status: 200 }));
    const [event] = dueEvents(lead(), config, []);
    const result = await sendMetaEvent({ ...config, test_event_code: "TEST1" }, event, fetchImpl as unknown as typeof fetch);
    expect(result).toEqual({ ok: true, response: '{"events_received":1,"echo":"***"}' });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/^https:\/\/graph\.facebook\.com\/v\d+\.\d+\/123456789\/events$/);
    expect(JSON.parse(String(init.body))).toMatchObject({ test_event_code: "TEST1", access_token: "EAAsecret", data: [{ event_name: "Schedule" }] });
  });

  it("builds the page view without cookies", () => {
    expect(minimalPageView({ fbc: "fb.1.2.IwAR", url: "https://x.com/lp", ip: "1.2.3.4", userAgent: "UA" }, "pv.1", new Date(5000))).toEqual({
      event_name: "PageView",
      event_time: 5,
      event_id: "pv.1",
      action_source: "website",
      event_source_url: "https://x.com/lp",
      user_data: { client_ip_address: "1.2.3.4", client_user_agent: "UA", fbc: "fb.1.2.IwAR" },
    });
  });
});
