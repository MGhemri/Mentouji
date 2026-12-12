import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, denied, errorOf, type Db, createDb, mkUser, mkRole } from "./helpers";
import { buildWorld } from "./fixtures";

/** Texte des documents juridiques : conservé, empreinte calculée par la base, versions immuables. Données fictives. */
let db: Db;
const o = { commit: true, aal: "aal2" } as const;
const u: Record<string, string> = {};
const act = <T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) =>
  as(db, user, (q) => q<T>(sql, params), o);

beforeAll(async () => {
  db = await createDb();
  await buildWorld(db);
  for (const [k, role] of [
    ["juriste", "JURISTE"],
    ["comptable", "COMPTABLE"],
  ] as const) {
    u[k] = await mkUser(db, k);
    await mkRole(db, u[k]!, role);
  }
});
afterAll(async () => {
  await db.drop();
});

describe("documents juridiques avec texte", () => {
  it("le juriste publie un texte ; la base calcule l'empreinte et numérote les versions", async () => {
    const q = "select legal_document_publish_text('cgu','fr','CGU',$1,'première version') as v";
    expect((await act<{ v: number }>(u.juriste!, q, ["Article 1. Texte fictif."]))[0]!.v).toBe(1);
    expect(
      (await act<{ v: number }>(u.juriste!, q, ["Article 1. Texte fictif modifié."]))[0]!.v,
    ).toBe(2);
    const row = (
      await db.admin.query(
        "select content, content_sha256 = encode(sha256(convert_to(content,'UTF8')),'hex') as ok from legal_documents where version = 1",
      )
    ).rows[0];
    expect(row.content).toBe("Article 1. Texte fictif.");
    expect(row.ok).toBe(true);
  });
  it("texte vide refusé, version existante immuable, autres rôles refusés", async () => {
    expect(
      await errorOf(
        act(u.juriste!, "select legal_document_publish_text('cgu','fr','CGU','  ','x')"),
      ),
    ).toMatch(/Texte/);
    expect(await denied(act(u.juriste!, "update legal_documents set content='x'"))).toBe(true);
    expect(
      await denied(
        act(u.comptable!, "select legal_document_publish_text('cgu','fr','CGU','x','x')"),
      ),
    ).toBe(true);
  });
});
