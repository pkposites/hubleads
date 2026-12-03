/* eslint-disable @typescript-eslint/no-unused-vars -- `catch (e)` kept for older mobile browsers */
/*!
 * Lead Hub tracker. Paste on the landing page:
 *   <script src="https://<lead-hub>/tracker.js" data-key="pk_..." async></script>
 *
 * - Keeps the visit's UTMs, click ids (gclid, fbclid...) and Meta pixel
 *   cookies (_fbp/_fbc).
 * - Sends a page_view on load and a whatsapp_click whenever a WhatsApp link
 *   (wa.me, api.whatsapp.com, whatsapp://) is opened, so each click becomes a
 *   row in Lead Hub. Sending never delays or blocks the click.
 * - Adds a short code to the WhatsApp message ("cód. 7F3K") so the attendant
 *   can find the row and fill in the phone.
 *
 * API for pages that open WhatsApp from their own code:
 *   LeadHub.whatsappUrl(url, answers?) -> records the click, returns url with code
 *   LeadHub.set({ pergunta: "resposta" }) -> answers (e.g. a quiz) sent with the click
 *   LeadHub.identify({ name, phone })    -> contact typed on the page, sent with the click
 *   LeadHub.track("evento", { value })   -> records any other event
 *   LeadHub.submit({ name, phone, email }) -> a form was sent: creates the lead
 *
 * Pages with a form instead of a WhatsApp button work too: a form sent with a
 * phone field (or the page's own Lead event with a phone typed on the page)
 * becomes a row, like a WhatsApp click.
 *
 * Also records the commercial events the page already fires through the Meta
 * pixel or Google Tag Manager (Lead, Contact, Schedule, Purchase...), without
 * touching them. Page views, scrolls and similar events are ignored.
 *
 * Consent (LGPD), with data-consent on the script tag:
 *   data-consent="banner"   -> shows a short consent banner (Aceitar/Recusar)
 *   data-consent="required" -> waits for LeadHub.consent(true|false) from the
 *                              page's own cookie banner
 * Until the visitor accepts, nothing is stored on the device and no visitor
 * id or origin is sent with events: a WhatsApp click sends only the contact
 * the person typed.
 * Measurement without cookies: for visitors who did not accept, Lead Hub's
 * server can still tell Meta about the page view and the WhatsApp click (when
 * the client turned it on), with only the ad click id read from the address
 * (fbclid, never a cookie) and the page address without its parameters. The
 * page view goes once, when the visitor refuses or leaves the page undecided.
 *
 * Every page load (with or without consent) also sends one anonymous "visit"
 * so the panel counts everyone who saw the page: no identifier and nothing
 * stored in the browser, only the campaign names and the referring site.
 * Accepting also calls fbq('consent', 'grant') and gtag consent "granted".
 */
(function () {
  "use strict";
  if (window.LeadHub && window.LeadHub.__loaded) return;

  var script =
    document.currentScript ||
    document.querySelector('script[src*="tracker.js"][data-key]');
  if (!script) return;

  var KEY = script.getAttribute("data-key");
  var ENDPOINT = new URL("/api/collect", script.src).toString();
  var CODE_ATTR = script.getAttribute("data-whatsapp-code"); // "false" disables
  var TRACKING_PARAMS = [
    "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term",
    "gclid", "gbraid", "wbraid", "fbclid", "ttclid", "msclkid",
    "campaign_id", "adset_id", "ad_id", "utm_id",
    "campaign_name", "adset_name", "ad_name", "placement", "site_source_name",
  ];
  var CODE_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  var WHATSAPP_RE = /^(https?:\/\/(wa\.me|(api|web|www)\.whatsapp\.com)\/|whatsapp:\/\/)/i;
  var ATTR_TTL_MS = 90 * 24 * 60 * 60 * 1000;
  var CONSENT_MODE = script.getAttribute("data-consent"); // "banner" | "required" | null
  // data-minimal="false" (opt-in, per page): without consent nothing about the
  // ad click leaves the browser (no measurement without cookies, no fbclid/fbc,
  // the page address without its parameters). Pages without it are unchanged.
  var NO_MINIMAL = script.getAttribute("data-minimal") === "false";
  var PRIVACY_URL =
    script.getAttribute("data-privacy-url") || new URL("/privacidade/" + encodeURIComponent(KEY || ""), script.src).toString();
  var STORED_KEYS = ["lh_vid", "lh_attr", "lh_code", "lh_code_enabled"];

  // The visitor's choice is the one thing kept before consent (it is needed
  // to remember the answer).
  function storedChoice() {
    try {
      return window.localStorage.getItem("lh_consent");
    } catch (e) {
      return null;
    }
  }
  var choice = CONSENT_MODE ? storedChoice() : null;
  if (CONSENT_MODE && !choice && typeof window.lhConsent === "boolean") choice = window.lhConsent ? "granted" : "denied";
  // Pages without the consent option keep the original behaviour.
  var tracking = !CONSENT_MODE || choice === "granted";

  // --- storage (never throws: private mode, blocked storage...) ------------
  // Without consent everything stays in memory, for this page only.
  var memory = {};
  var LOADED_AT = Date.now();
  function get(name) {
    if (tracking) {
      try {
        var v = window.localStorage.getItem(name);
        if (v !== null) return v;
      } catch (e) {}
    }
    return memory[name] || null;
  }
  function set(name, value) {
    memory[name] = value;
    if (!tracking) return;
    try {
      window.localStorage.setItem(name, value);
    } catch (e) {}
  }
  function session(name, value) {
    if (!tracking) return value === undefined ? null : undefined;
    try {
      if (value === undefined) return window.sessionStorage.getItem(name);
      window.sessionStorage.setItem(name, value);
    } catch (e) {}
    return null;
  }
  function cookie(name) {
    var m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : null;
  }

  function random(n, chars) {
    var out = "";
    var bytes = new Uint8Array(n);
    (window.crypto || window.msCrypto).getRandomValues(bytes);
    for (var i = 0; i < n; i++) out += chars[bytes[i] % chars.length];
    return out;
  }

  var visitorId = get("lh_vid");
  if (!visitorId) {
    visitorId = random(20, "abcdefghijklmnopqrstuvwxyz0123456789");
    set("lh_vid", visitorId);
  }

  function code() {
    var c = get("lh_code");
    if (!c) {
      c = random(4, CODE_CHARS);
      set("lh_code", c);
    }
    return c;
  }

  // --- attribution ---------------------------------------------------------
  // Pages may strip campaign names from the address bar before the Meta pixel
  // runs (health-related wording must not reach Meta) and leave the original
  // address in window.lhLandingUrl; the origin is read from there.
  function landingUrl() {
    var original = window.lhLandingUrl;
    if (typeof original === "string" && original.indexOf(window.location.origin + window.location.pathname) === 0) {
      return original.split("#")[0];
    }
    return window.location.href.split("#")[0];
  }
  function readAttribution() {
    var stored = null;
    try {
      stored = JSON.parse(get("lh_attr") || "null");
    } catch (e) {}
    if (stored && Date.now() - stored.saved_at > ATTR_TTL_MS) stored = null;

    var params = new URLSearchParams(landingUrl().split("?")[1] || "");
    var fromUrl = {};
    var hasParams = false;
    TRACKING_PARAMS.forEach(function (p) {
      var v = params.get(p);
      if (v) {
        fromUrl[p] = v.slice(0, 500);
        hasParams = true;
      }
    });
    // Every other parameter too (custom ones the ad or the page may use).
    var all = {};
    var count = 0;
    params.forEach(function (v, k) {
      if (v && count < 30 && k.length <= 60) {
        all[k] = v.slice(0, 300);
        count++;
      }
    });
    if (count) fromUrl.url_params = all;

    // A visit that arrives with tracking params replaces the previous ones;
    // otherwise the last known source is kept (e.g. the visitor came back).
    var attr = stored;
    if (hasParams || !stored) {
      attr = fromUrl;
      attr.landing_url = landingUrl().split("#")[0];
      attr.referrer = document.referrer || null;
      attr.first_seen_at = (stored && stored.first_seen_at) || new Date().toISOString();
      attr.saved_at = Date.now();
      set("lh_attr", JSON.stringify(attr));
    }

    var result = {};
    for (var k in attr) if (k !== "saved_at" && k !== "url_params" && attr[k] != null) result[k] = attr[k];
    urlParams = attr.url_params || {};
    // The Google tag keeps the ad click in a cookie ("GCL.<time>.<gclid>"):
    // used when the address lost it, and only when nothing says the visit
    // came from somewhere else.
    var otherSource = result.fbclid || result.ttclid || result.msclkid || result.gbraid || result.wbraid ||
      (result.utm_source && !/google/i.test(result.utm_source));
    if (!result.gclid && !otherSource) {
      var gcl = (cookie("_gcl_aw") || "").split(".");
      if (gcl.length >= 3 && gcl[2]) result.gclid = gcl.slice(2).join(".").slice(0, 500);
    }
    result.fbp = cookie("_fbp") || undefined;
    result.fbc =
      cookie("_fbc") ||
      (result.fbclid ? "fb.1." + (attr.saved_at || Date.now()) + "." + result.fbclid : undefined);
    return result;
  }

  var urlParams = {};
  var attribution = tracking ? readAttribution() : {};

  // --- sending -------------------------------------------------------------
  function send(event) {
    if (!tracking && event.type !== "whatsapp_click" && event.type !== "form_submit" && event.type !== "identify") return;
    event.key = KEY;
    event.visitor_id = visitorId;
    event.url = window.location.href.split("#")[0];
    event.title = document.title;
    if (tracking) {
      // The Meta pixel writes _fbp (and _fbc) after it loads, usually after
      // this script read them: look again when something is sent.
      var fbp = cookie("_fbp");
      if (fbp) attribution.fbp = fbp;
      var fbc = cookie("_fbc");
      if (fbc) attribution.fbc = fbc;
      event.attribution = attribution;
      event.url_params = urlParams;
    }
    if (CONSENT_MODE) event.consent = tracking;
    if (CONSENT_MODE && !tracking && NO_MINIMAL) {
      // The contact the person typed still goes; the ad click does not.
      event.url = window.location.origin + window.location.pathname;
      event.ad_ids = false;
    } else if (CONSENT_MODE && !tracking && (event.type === "whatsapp_click" || event.type === "form_submit")) {
      event.minimal = minimal();
    }
    post(event);
  }

  // --- measurement without cookies (visitors who did not accept) ----------
  // Only what the address shows: the page without its parameters and the Meta
  // ad click id, never a cookie or anything stored on the device.
  function minimal() {
    var out = { landing_url: window.location.origin + window.location.pathname };
    var fbclid = new URLSearchParams(landingUrl().split("?")[1] || "").get("fbclid");
    if (fbclid && /^[A-Za-z0-9_-]{4,500}$/.test(fbclid)) out.fbc = "fb.1." + LOADED_AT + "." + fbclid;
    return out;
  }
  // Once per page load, when the visitor refused or left the page undecided:
  // whoever accepts is counted by the page's own Meta pixel instead.
  var viewSent = false;
  function minimalView() {
    if (!CONSENT_MODE || NO_MINIMAL || choice === "granted" || viewSent) return;
    viewSent = true;
    post({ key: KEY, type: "meta_view", visitor_id: "anonymous", minimal: minimal() });
  }

  function post(event) {
    var body = JSON.stringify(event);
    try {
      // text/plain avoids a CORS preflight; sendBeacon survives navigation.
      var blob = new Blob([body], { type: "text/plain" });
      if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, blob)) return;
    } catch (e) {}
    try {
      fetch(ENDPOINT, { method: "POST", body: body, keepalive: true, headers: { "Content-Type": "text/plain" } });
    } catch (e) {}
  }

  // Anonymous visit, on every page load with or without consent, so the panel
  // counts everyone who saw the page (a fair conversion rate). Nothing is
  // stored in the browser and no identifier is sent: only where the visit came
  // from (campaign names, whether an ad click id was present, the referring
  // site). The server counts each person once a day without keeping who.
  var VISIT_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "campaign_name", "adset_name", "ad_name"];
  var CLICK_IDS = ["gclid", "gbraid", "wbraid", "fbclid", "ttclid", "msclkid"];
  function countVisit() {
    var params = new URLSearchParams(landingUrl().split("?")[1] || "");
    var source = { landing_url: window.location.origin };
    VISIT_PARAMS.forEach(function (p) {
      var v = params.get(p);
      if (v) source[p] = v.slice(0, 200);
    });
    CLICK_IDS.forEach(function (p) {
      if (params.get(p)) source[p] = "1";
    });
    try {
      if (document.referrer) source.referrer = new URL(document.referrer).origin;
    } catch (e) {}
    // How this page installed the script, so the panel can check it against the standard.
    var setup = { consent: CONSENT_MODE === "banner" || CONSENT_MODE === "required" ? CONSENT_MODE : "none" };
    post({ key: KEY, type: "visit", visitor_id: "anonymous", attribution: source, setup: setup });
  }

  function codeEnabled() {
    if (CODE_ATTR === "false") return false;
    return get("lh_code_enabled") !== "false";
  }

  function fieldOnPage(selector, max) {
    var inputs = document.querySelectorAll(selector);
    for (var i = 0; i < inputs.length; i++) {
      var v = inputs[i].value && inputs[i].value.trim();
      if (v) return v.slice(0, max);
    }
    return undefined;
  }
  function nameOnPage() {
    return fieldOnPage(
      'input[name="nome" i], input[name="name" i], input[name*="nome" i], input[id*="nome" i], input[autocomplete="name"]',
      120
    );
  }
  function phoneOnPage() {
    return fieldOnPage(
      'input[type="tel"], input[name*="telefone" i], input[name*="phone" i], input[name*="whats" i], input[name*="celular" i], input[autocomplete="tel"]',
      40
    );
  }

  // Contact given through LeadHub.identify (e.g. a name/phone step before WhatsApp).
  var contact = {};
  try {
    contact = JSON.parse(session("lh_contact") || "{}") || {};
  } catch (e) {}

  function withCode(url) {
    if (!codeEnabled()) return url;
    var tag = "(cód. " + code() + ")";
    try {
      var u = new URL(url);
      var text = u.searchParams.get("text");
      if (text && text.indexOf(tag) !== -1) return url;
      u.searchParams.set("text", text ? text + " " + tag : "Olá! Vim pelo site. " + tag);
      return u.toString();
    } catch (e) {
      return url;
    }
  }

  // Answers collected on the page (quiz, form steps) travel with the click and
  // end up as columns in the sheet. Kept for the tab's lifetime.
  var answers = {};
  try {
    answers = JSON.parse(session("lh_answers") || "{}") || {};
  } catch (e) {}
  function setAnswers(values) {
    if (!values || typeof values !== "object") return;
    for (var k in values) {
      var v = values[k];
      if (v === null || v === undefined || v === "") delete answers[k];
      else answers[k] = Array.isArray(v) ? v.join(", ") : v;
    }
    session("lh_answers", JSON.stringify(answers));
  }

  var lastClick = 0;
  function recordClick(url) {
    var now = Date.now();
    if (now - lastClick < 1500) return; // one click, one row
    lastClick = now;
    var data = { whatsapp_url: String(url).split("?")[0] };
    for (var k in answers) data[k] = answers[k];
    send({
      type: "whatsapp_click",
      code: codeEnabled() ? code() : undefined,
      name: contact.name || nameOnPage(),
      phone: contact.phone || phoneOnPage(),
      data: data,
    });
  }

  // A form sent (no WhatsApp in between): the lead comes with what was typed.
  var lastForm = 0;
  function recordForm(info) {
    info = info || {};
    var now = Date.now();
    // The same person already counted by a click or by this form a moment ago.
    if (now - lastForm < 10000 || now - lastClick < 10000) return;
    var name = String(info.name || contact.name || nameOnPage() || "").trim().slice(0, 120);
    var phone = String(info.phone || contact.phone || phoneOnPage() || "").trim().slice(0, 40);
    if (phone.replace(/\D/g, "").length < 10) return;
    lastForm = now;
    var data = { via: "formulario" };
    var email = String(info.email || emailOnPage() || "").trim().slice(0, 200);
    if (email) data.email = email;
    for (var k in answers) data[k] = answers[k];
    send({
      type: "form_submit",
      code: codeEnabled() ? code() : undefined,
      name: name || undefined,
      phone: phone,
      data: data,
    });
  }

  function fieldIn(form, selector, max) {
    var inputs = form.querySelectorAll(selector);
    for (var i = 0; i < inputs.length; i++) {
      var v = inputs[i].value && inputs[i].value.trim();
      if (v) return v.slice(0, max);
    }
    return undefined;
  }
  var NAME_FIELDS = 'input[name="nome" i], input[name="name" i], input[name*="nome" i], input[id*="nome" i], input[autocomplete="name"]';
  var PHONE_FIELDS = 'input[type="tel"], input[name*="telefone" i], input[name*="phone" i], input[name*="whats" i], input[name*="celular" i], input[autocomplete="tel"]';
  var EMAIL_FIELDS = 'input[type="email"], input[name*="email" i], input[autocomplete="email"]';
  function emailOnPage() {
    return fieldOnPage(EMAIL_FIELDS, 200);
  }

  document.addEventListener(
    "submit",
    function (e) {
      var form = e.target;
      if (!form || !form.querySelectorAll) return;
      var phone = fieldIn(form, PHONE_FIELDS, 40);
      if (!phone) return;
      recordForm({ name: fieldIn(form, NAME_FIELDS, 120), phone: phone, email: fieldIn(form, EMAIL_FIELDS, 200) });
    },
    true
  );

  function isWhatsApp(url) {
    return typeof url === "string" && WHATSAPP_RE.test(url);
  }

  // Links: rewrite the href before the browser follows it.
  document.addEventListener(
    "click",
    function (e) {
      var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      if (!a || !isWhatsApp(a.href)) return;
      a.href = withCode(a.href);
      recordClick(a.href);
    },
    true
  );

  // Buttons that call window.open("https://wa.me/...").
  var originalOpen = window.open;
  window.open = function (url) {
    var args = Array.prototype.slice.call(arguments);
    if (isWhatsApp(String(url))) {
      args[0] = withCode(String(url));
      recordClick(args[0]);
    }
    return originalOpen.apply(window, args);
  };

  // Learn the page's settings for next time (the first click uses the default).
  function pageView() {
    send({ type: "page_view" });
    try {
      fetch(ENDPOINT + "?key=" + encodeURIComponent(KEY), { method: "GET" })
        .then(function (r) {
          return r.ok ? r.json() : null;
        })
        .then(function (cfg) {
          if (cfg && typeof cfg.whatsapp_code === "boolean") set("lh_code_enabled", String(cfg.whatsapp_code));
        })
        .catch(function () {});
    } catch (e) {}
  }

  // --- events the page already fires (Meta pixel, Google Tag Manager) -----
  // Read-only: the pixel's own requests are observed and GTM's dataLayer is
  // read; neither is changed. Views, scrolls and other events with no
  // commercial meaning are dropped.
  var NOISE =
    /^(pageview|page_view|viewcontent|view_content|view_item|view_item_list|view_promotion|view_search_results|scroll|scroll_depth|user_engagement|session_start|first_visit|timer|click|file_download|form_start|video_start|video_progress|video_complete|subscribedbuttonclick|microdata|inputdata|(gtm|gtag|optimize)\..*)$/i;
  // Google's recommended names shown with Meta's standard names.
  var GA4_TO_META = {
    generate_lead: "Lead",
    sign_up: "CompleteRegistration",
    begin_checkout: "InitiateCheckout",
    add_to_cart: "AddToCart",
    add_payment_info: "AddPaymentInfo",
    purchase: "Purchase",
    contact: "Contact",
    schedule: "Schedule",
    subscribe: "Subscribe",
  };
  var FORM_EVENTS = /^(Lead|CompleteRegistration|SubmitApplication)$/;
  var lastEvent = {};
  var eventCount = 0;
  function pageEvent(name, source, params) {
    if (typeof name !== "string") return;
    name = name.replace(/^\s+|\s+$/g, "").slice(0, 60);
    if (!name || NOISE.test(name)) return;
    name = GA4_TO_META[name.toLowerCase()] || name;
    var now = Date.now();
    if (lastEvent[name] && now - lastEvent[name] < 3000) return; // same event from pixel and GTM
    lastEvent[name] = now;
    if (++eventCount > 40) return;
    var data = { event: name, source: source };
    if (params && typeof params === "object") {
      ["value", "currency", "content_name", "pixel_id"].forEach(function (k) {
        var v = params[k];
        if ((typeof v === "string" && v && v.length <= 100) || (typeof v === "number" && isFinite(v))) data[k] = v;
      });
    }
    send({ type: "lp_event", data: data });
    // The page's own "lead sent" event: a form without WhatsApp (needs a phone typed on the page).
    if (FORM_EVENTS.test(name)) recordForm();
  }

  function pixelRequest(url) {
    if (typeof url !== "string" || !/^https:\/\/(www\.)?facebook\.com\/tr\/?\?/.test(url)) return;
    var q;
    try {
      q = new URL(url).searchParams;
    } catch (e) {
      return;
    }
    pageEvent(q.get("ev"), "pixel", {
      value: q.get("cd[value]"),
      currency: q.get("cd[currency]"),
      content_name: q.get("cd[content_name]"),
      pixel_id: q.get("id"),
    });
  }

  var layerIndex = 0;
  function readDataLayer() {
    var layer = window.dataLayer;
    if (!layer || typeof layer.length !== "number") return;
    for (; layerIndex < layer.length; layerIndex++) {
      var item = layer[layerIndex];
      if (!item || typeof item !== "object") continue;
      if (item[0] === "event" && typeof item[1] === "string") {
        pageEvent(item[1], "gtag", item[2]); // gtag("event", name, params)
      } else if (typeof item.event === "string") {
        pageEvent(item.event, "gtm", item.ecommerce && typeof item.ecommerce === "object" ? item.ecommerce : item);
      }
    }
  }

  var api = {
    __loaded: true,
    visitorId: visitorId,
    whatsappUrl: function (url, values) {
      setAnswers(values);
      var withTag = withCode(url);
      recordClick(withTag);
      return withTag;
    },
    set: setAnswers,
    identify: function (info) {
      if (!info) return;
      if (info.name) contact.name = String(info.name).trim().slice(0, 120);
      if (info.phone) contact.phone = String(info.phone).trim().slice(0, 40);
      session("lh_contact", JSON.stringify(contact));
      // Also updates a row created by an earlier click of this visitor.
      if (contact.name || contact.phone) send({ type: "identify", name: contact.name, phone: contact.phone });
    },
    submit: function (info) {
      if (info && typeof info === "object") {
        if (info.name) contact.name = String(info.name).trim().slice(0, 120);
        if (info.phone) contact.phone = String(info.phone).trim().slice(0, 40);
      }
      lastForm = 0;
      recordForm(info);
    },
    track: function (type, data) {
      pageEvent(type, "api", data);
    },
  };
  window.LeadHub = api;

  // --- tracking (only with consent, or on pages without the option) --------
  var started = false;
  function startTracking() {
    if (started) return;
    started = true;
    try {
      if (window.PerformanceObserver) {
        // buffered: also sees what the pixel sent before this script loaded.
        new PerformanceObserver(function (list) {
          if (window.LeadHub !== api) return;
          list.getEntries().forEach(function (entry) {
            pixelRequest(entry.name);
          });
        }).observe({ type: "resource", buffered: true });
      }
    } catch (e) {}

    var polls = 0;
    (function poll() {
      if (window.LeadHub !== api) return;
      try {
        readDataLayer();
      } catch (e) {}
      if (++polls < 1800) setTimeout(poll, 1000);
    })();

    pageView();
  }

  // --- consent (LGPD) ------------------------------------------------------
  var banner = null;
  function applyConsent(granted) {
    if (!CONSENT_MODE) return;
    choice = granted ? "granted" : "denied";
    try {
      window.localStorage.setItem("lh_consent", choice);
    } catch (e) {}
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    banner = null;
    if (!granted) minimalView();
    // Pages that start the pixel and Google tags with consent revoked/denied
    // are released (or kept blocked) together with Lead Hub.
    var g = granted ? "granted" : "denied";
    try {
      if (typeof window.fbq === "function") window.fbq("consent", granted ? "grant" : "revoke");
    } catch (e) {}
    try {
      if (typeof window.gtag === "function") {
        window.gtag("consent", "update", { ad_storage: g, analytics_storage: g, ad_user_data: g, ad_personalization: g });
      }
    } catch (e) {}

    if (granted && !tracking) {
      tracking = true;
      // What this page already had in memory may now be kept.
      for (var k in memory) set(k, memory[k]);
      session("lh_answers", JSON.stringify(answers));
      session("lh_contact", JSON.stringify(contact));
      attribution = readAttribution();
      startTracking();
    } else if (!granted) {
      tracking = false;
      attribution = {};
      urlParams = {};
      STORED_KEYS.forEach(function (name) {
        try {
          window.localStorage.removeItem(name);
        } catch (e) {}
      });
      try {
        window.sessionStorage.removeItem("lh_answers");
        window.sessionStorage.removeItem("lh_contact");
      } catch (e) {}
    }
  }

  function showBanner() {
    if (CONSENT_MODE !== "banner" || choice || banner || !document.body) return;
    banner = document.createElement("div");
    banner.setAttribute("role", "dialog");
    banner.setAttribute("aria-label", "Privacidade");
    banner.setAttribute("data-leadhub-consent", "");
    banner.style.cssText =
      "position:fixed;left:12px;right:12px;bottom:12px;max-width:560px;margin:0 auto;z-index:2147483647;" +
      "background:#18181b;color:#fff;border-radius:12px;padding:14px 16px;box-shadow:0 8px 30px rgba(0,0,0,.25);" +
      "font:14px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;";
    var text = document.createElement("p");
    text.style.cssText = "margin:0 0 10px;";
    text.appendChild(
      document.createTextNode(
        "Usamos cookies para medir e melhorar nossos anúncios. Se recusar, nada fica guardado no seu aparelho: só contamos, sem cookies, " +
          "as visitas e os contatos que vêm dos anúncios. "
      )
    );
    var link = document.createElement("a");
    link.href = PRIVACY_URL;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = "Política de privacidade";
    link.style.cssText = "color:#fff;text-decoration:underline;";
    text.appendChild(link);
    banner.appendChild(text);
    var row = document.createElement("div");
    row.style.cssText = "display:flex;gap:8px;";
    [
      ["Recusar cookies", false, "background:transparent;color:#fff;border:1px solid rgba(255,255,255,.6);"],
      ["Aceitar", true, "background:#fff;color:#18181b;border:1px solid #fff;"],
    ].forEach(function (b) {
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = b[0];
      button.style.cssText = "flex:1;min-height:42px;border-radius:8px;font:600 14px system-ui,sans-serif;cursor:pointer;" + b[2];
      button.addEventListener("click", function () {
        applyConsent(b[1]);
      });
      row.appendChild(button);
    });
    banner.appendChild(row);
    document.body.appendChild(banner);
  }

  api.consent = function (granted) {
    applyConsent(!!granted);
  };
  api.consentStatus = function () {
    return CONSENT_MODE ? choice || "pending" : "not_required";
  };

  try {
    countVisit();
  } catch (e) {}

  function ready() {
    if (tracking) startTracking();
    else if (choice === "denied") minimalView();
    else showBanner();
  }
  // Undecided visitors are counted when they leave or switch away from the page.
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden" && !choice) minimalView();
  });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", ready);
  } else {
    ready();
  }
})();
