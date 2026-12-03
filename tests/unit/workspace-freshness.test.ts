import { beforeEach, describe, expect, it, vi } from "vitest";
import { currentSession } from "@/lib/session";
import { call } from "@/lib/db";
import { GET } from "@/app/api/workspaces/[slug]/freshness/route";

vi.mock("@/lib/session", () => ({ currentSession: vi.fn() }));
vi.mock("@/lib/db", () => ({ call: vi.fn() }));

const session = {
  token: "synthetic-session",
  workspace: { id: "example", name: "Example workspace", slug: "equipe-a", role: "atendente" as const },
};
const request = (slug: string) => GET(new Request("https://example.test/freshness"), {
  params: Promise.resolve({ slug }),
});

describe("workspace freshness route", () => {
  beforeEach(() => vi.resetAllMocks());

  it("returns only authorized workspace signals and prevents caching", async () => {
    vi.mocked(currentSession).mockResolvedValue(session);
    vi.mocked(call).mockResolvedValue({ waiting: 2, due: 1, latest: null, leadName: "never return" });
    const result = await request("equipe-a");
    expect(result.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await result.json()).toEqual({ waiting: 2, due: 1, latest: null });
    expect(call).toHaveBeenCalledWith("lh_queue_count", { p_token: session.token });
  });

  it("does not look up counts for a different or unauthenticated workspace", async () => {
    vi.mocked(currentSession).mockResolvedValueOnce(session).mockResolvedValueOnce(null);
    expect((await request("equipe-b")).status).toBe(404);
    expect((await request("equipe-a")).status).toBe(404);
    expect(call).not.toHaveBeenCalled();
  });

  it("does not expose internal errors", async () => {
    vi.mocked(currentSession).mockResolvedValue(session);
    vi.mocked(call).mockRejectedValue(new Error("not public"));
    const result = await request("equipe-a");
    expect(result.status).toBe(503);
    expect(await result.text()).toBe("");
  });
});
