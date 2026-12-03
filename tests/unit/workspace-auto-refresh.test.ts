// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AutoRefresh } from "@/app/w/[slug]/(painel)/auto-refresh";
import { NewLeadAlert } from "@/app/w/[slug]/(painel)/new-lead-alert";

const { router } = vi.hoisted(() => ({ router: { refresh: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const unchanged = { waiting: 0, due: 0, latest: null };
const fetchMock = vi.fn();
let root: Root;
let host: HTMLDivElement;
let visible: "hidden" | "visible";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", fetchMock);
  vi.resetAllMocks();
  visible = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visible);
  fetchMock.mockImplementation(async () => Response.json(unchanged));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount() {
  act(() => root.render(createElement(AutoRefresh, { slug: "equipe-a", ...unchanged })));
}
async function tick(ms = 15_000) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

describe("automatic workspace refresh", () => {
  it("does not reload unchanged views, but still reloads once per minute for other changes", async () => {
    mount();
    await tick();
    await tick();
    await tick();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/workspaces/equipe-a/freshness");
    expect(router.refresh).not.toHaveBeenCalled();
    await tick();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    { ...unchanged, latest: "2026-12-03T12:00:00Z" },
    { ...unchanged, due: 1 },
    { ...unchanged, waiting: 1 },
  ])("refreshes changed queue state on the next probe (%o)", async (next) => {
    fetchMock.mockImplementation(async () => Response.json(next));
    mount();
    await tick();
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("avoids background tabs and keeps dialogs and input edits intact", async () => {
    mount();
    visible = "hidden";
    await tick();
    visible = "visible";
    const input = document.body.appendChild(document.createElement("input"));
    input.focus();
    await tick();
    input.remove();
    const dialog = document.body.appendChild(document.createElement("dialog"));
    dialog.open = true;
    await tick();
    dialog.remove();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("falls back to full refresh when the probe is unavailable", async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 503 }));
    mount();
    await tick();
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("rechecks for editing after an in-flight request resolves", async () => {
    let respond: (response: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => { respond = resolve; }));
    mount();
    await tick();
    const input = document.body.appendChild(document.createElement("input"));
    input.focus();
    await act(async () => { respond(Response.json({ ...unchanged, waiting: 1 })); });
    input.remove();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("keeps initial historical openings quiet, but alerts when the first lead arrives", () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, "vibrate", { configurable: true, value: vibrate });
    act(() => root.render(createElement(NewLeadAlert, { latest: null })));
    expect(vibrate).not.toHaveBeenCalled();
    act(() => root.render(createElement(NewLeadAlert, { latest: "2026-12-03T12:00:00Z" })));
    expect(vibrate).toHaveBeenCalledTimes(1);
    Reflect.deleteProperty(navigator, "vibrate");
  });
});
