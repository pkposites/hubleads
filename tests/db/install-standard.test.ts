import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, createPool, SERVER_SECRET, setupAdmin, setupWorkspace, type Setup } from "./harness";

type Overview = { id: string; pages: { id: string; setup: Record<string, string> | null }[]; meta: { configured: boolean }; meta_leads_30d: number };

describe("installation standard: how each page installed the script", () => {
  let pool: Pool;
  let master: { token: string };
  let client: Setup;
  const note = (setup: unknown, key = client.key) =>
    anon(pool, "select lh_server_note_page_setup($1, $2, $3) is null as r", [SERVER_SECRET, key, JSON.stringify(setup)]);
  const setupOf = async () => (await pool.query("select setup, setup_at from lh_pages where id = $1", [client.pageId])).rows[0];

  beforeAll(async () => {
    pool = createPool();
    master = await setupAdmin(pool);
    client = await setupWorkspace(pool, "Cliente Padrão");
  });
  afterAll(() => pool.end());

  it("keeps only the consent mode and the script address, cleaned", async () => {
    await note({ consent: "banner", script_host: "CadeoLead.com.br", extra: "x" });
    expect((await setupOf()).setup).toEqual({ consent: "banner", script_host: "cadeolead.com.br" });
    await note({ consent: "qualquer", script_host: "não é host" });
    expect((await setupOf()).setup).toEqual({});
  });

  it("writes at most once an hour unless it changes; needs the server secret", async () => {
    await note({ consent: "required", script_host: "cadeolead.com.br" });
    const first = (await setupOf()).setup_at;
    await note({ consent: "required", script_host: "cadeolead.com.br" });
    expect((await setupOf()).setup_at).toEqual(first);
    await expect(anon(pool, "select lh_server_note_page_setup('errado', $1, '{}') as r", [client.key])).rejects.toMatchObject({ code: "LH401" });
  });

  it("the overview lists every client the admin sees, and only those", async () => {
    const all = await anon<Overview[]>(pool, "select lh_admin_install_overview($1) as r", [master.token]);
    const mine = all.find((c) => c.id === client.workspaceId)!;
    expect(mine.pages[0].setup).toEqual({ consent: "required", script_host: "cadeolead.com.br" });
    expect(mine.meta.configured).toBe(false);
    expect(mine).toMatchObject({ meta_leads_30d: 0 });
    const g = await anon<{ login: string; password: string }>(pool, "select lh_admin_create_gestor($1, $2) as r", [
      master.token,
      `g-${randomUUID().slice(0, 8)}@example.com`,
    ]);
    const token = (await anon<{ token: string }>(pool, "select lh_admin_login($1, $2) as r", [g.login, g.password])).token;
    expect((await anon<Overview[]>(pool, "select lh_admin_install_overview($1) as r", [token])).map((c) => c.id)).not.toContain(client.workspaceId);
  });
});
