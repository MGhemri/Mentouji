import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, denied, errorOf, mkUser, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Justificatifs de dossier : métadonnées + contrôle d'accès (le fichier vit dans un bucket privé). */
let db: Db;
let w: World;
let owner: string;
let org: string;
beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  owner = await mkUser(db, "propdoc");
  org = (
    await as(
      db,
      owner,
      (q) => q<{ id: string }>("select organization_apply('SELLER','Doc fictif',$1) id", [w.t1]),
      { commit: true },
    )
  )[0]!.id;
  await db.admin.query(
    "insert into dossier_assignments (organization_id, user_id) values ($1,$2)",
    [org, w.u.commercialT1],
  );
});
afterAll(async () => db.drop());

const sha = "a".repeat(64);
const reg = (
  u: string,
  o: string,
  id = randomUUID(),
  mime = "application/pdf",
  size = 1000,
  hash = sha,
) =>
  as(
    db,
    u,
    (q) => q("select document_register($1,'registration',$2,$3,$4,$5)", [o, id, mime, size, hash]),
    { commit: true, aal: "aal2" },
  ).then(() => id);

describe("justificatifs de dossier", () => {
  it("le propriétaire d'une candidature (sans rôle) enregistre un justificatif ; le chemin est dérivé de l'organisation", async () => {
    const id = await reg(owner, org);
    const row = (
      await db.admin.query("select storage_path from dossier_documents where id=$1", [id])
    ).rows[0];
    expect(row.storage_path).toBe(`${org}/${id}`);
  });
  it("refus : type de fichier hors liste blanche, taille excessive, empreinte invalide, organisation étrangère", async () => {
    expect(await denied(reg(owner, org, randomUUID(), "application/x-msdownload"))).toBe(true);
    expect(await errorOf(reg(owner, org, randomUUID(), "application/pdf", 99_999_999))).toMatch(
      /volumineux/,
    );
    expect(await denied(reg(owner, org, randomUUID(), "application/pdf", 10, "xyz"))).toBe(true);
    expect(await denied(reg(owner, w.orgA))).toBe(true);
    expect(await denied(reg(w.u.buyer1, org))).toBe(true);
  });
  it("visibilité : propriétaire et commercial affecté oui ; autre commercial, autre vendeur, autre acheteur non", async () => {
    const n = async (u: string) =>
      (await as(db, u, (q) => q("select id from dossier_documents"), { aal: "aal2" })).length;
    expect(await n(owner)).toBe(1);
    expect(await n(w.u.commercialT1)).toBe(1);
    expect(await n(w.u.managerT1)).toBe(1);
    expect(await n(w.u.commercialT2)).toBe(0);
    expect(await n(w.u.sellerA)).toBe(0);
    expect(await n(w.u.buyer1)).toBe(0);
  });
  it("revue : commercial affecté, motif obligatoire au refus ; le propriétaire ne valide pas son propre justificatif", async () => {
    const id = (await db.admin.query("select id from dossier_documents limit 1")).rows[0].id;
    expect(
      await denied(
        as(db, owner, (q) => q("select document_review($1,true,null)", [id]), { aal: "aal2" }),
      ),
    ).toBe(true);
    expect(
      await denied(
        as(db, w.u.commercialT2, (q) => q("select document_review($1,true,null)", [id]), {
          aal: "aal2",
        }),
      ),
    ).toBe(true);
    expect(
      await denied(
        as(db, w.u.commercialT1, (q) => q("select document_review($1,false,'')", [id]), {
          aal: "aal2",
        }),
      ),
    ).toBe(true);
    await as(db, w.u.commercialT1, (q) => q("select document_review($1,false,'illisible')", [id]), {
      commit: true,
      aal: "aal2",
    });
    expect(
      (
        await db.admin.query(
          "select status::text s, review_reason r from dossier_documents where id=$1",
          [id],
        )
      ).rows[0],
    ).toEqual({ s: "rejected", r: "illisible" });
  });

  it("retrait d'un justificatif : déposant seulement, jamais s'il est accepté, ligne conservée et marquée retirée", async () => {
    const id = await reg(owner, org);
    const stranger = await mkUser(db, "etrangerdoc");
    const rm = (u: string, doc: string) =>
      as(db, u, (q) => q("select document_remove($1)", [doc]), { commit: true });
    expect(await errorOf(rm(stranger, id))).toMatch(/introuvable/);
    await rm(owner, id);
    const row = (await db.admin.query("select removed_at from dossier_documents where id=$1", [id]))
      .rows[0];
    expect(row.removed_at).not.toBeNull();
    expect(await errorOf(rm(owner, id))).toMatch(/introuvable/); // déjà retiré
    const ok = await reg(owner, org);
    await as(db, w.u.commercialT1, (q) => q("select document_review($1,true,null)", [ok]), {
      commit: true,
      aal: "aal2",
    });
    expect(await errorOf(rm(owner, ok))).toMatch(/accepté/);
  });
});
