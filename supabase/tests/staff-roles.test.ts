import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, denied, errorOf, type Db, createDb, mkUser, mkRole } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Rôles d'équipe : comptable, juriste, support, modérateur ; moindre privilège, nominations, journal. Données fictives. */
let db: Db;
let w: World;
const o = { commit: true, aal: "aal2" } as const;
const u: Record<string, string> = {};
let orderId: string;
let returnId: string;
let invoiceId: string;
let productId: string;

const act = <T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) =>
  as(db, user, (q) => q<T>(sql, params), o);

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  for (const [k, role] of [
    ["manager", "MANAGER"],
    ["comptable", "COMPTABLE"],
    ["juriste", "JURISTE"],
    ["support", "SUPPORT"],
    ["moderateur", "MODERATEUR"],
  ] as const) {
    u[k] = await mkUser(db, k);
    await mkRole(db, u[k]!, role);
  }
  orderId = (
    await db.admin.query(
      "insert into orders (buyer_id, store_id, status, total_cents, address) values ($1,$2,'delivered',1000,'{\"line\":\"1 rue fictive\"}') returning id",
      [w.u.buyer1, w.s.a1],
    )
  ).rows[0].id;
  returnId = (
    await db.admin.query(
      "insert into order_returns (order_id, requested_by, reason, status) values ($1,$2,'litige','rejected') returning id",
      [orderId, w.u.buyer1],
    )
  ).rows[0].id;
  invoiceId = (
    await db.admin.query(
      "insert into seller_invoices (organization_id, period, number, amount_cents, vat_cents, total_cents, publisher, due_at) values ($1,'2026-11-01','MJ-TEST-1',1000,190,1190,'{}', now()+interval '10 days') returning id",
      [w.orgA],
    )
  ).rows[0].id;
  const cat = (
    await db.admin.query(
      "insert into categories (slug, name_fr, name_ar, active) values ('c-test','C','ج',true) returning id",
    )
  ).rows[0].id;
  productId = (
    await db.admin.query(
      "insert into products (store_id, category_id, name_fr, status) values ($1,$2,'Produit test','submitted') returning id",
      [w.s.a1, cat],
    )
  ).rows[0].id;
});
afterAll(async () => db.drop());

describe("nominations", () => {
  const grant = (user: string, target: string, role: string) =>
    act(user, `select grant_role($1,'${role}','global',null,'nomination')`, [target]);
  it("le manager nomme support, modérateur et commercial ; jamais comptable, juriste, manager ni administrateur", async () => {
    const t = await mkUser(db, "recrue");
    for (const r of ["SUPPORT", "MODERATEUR", "COMMERCIAL"]) {
      expect(await errorOf(grant(u.manager!, t, r)), r).toBe("");
    }
    for (const r of ["COMPTABLE", "JURISTE", "MANAGER", "ADMIN"]) {
      expect(await errorOf(grant(u.manager!, t, r)), r).toMatch(/administrateur/);
    }
  });
  it("l'administrateur nomme comptable et juriste ; support et modérateur ne nomment personne", async () => {
    const t = await mkUser(db, "recrue2");
    expect(await errorOf(grant(w.u.admin, t, "COMPTABLE"))).toBe("");
    expect(await errorOf(grant(w.u.admin, t, "JURISTE"))).toBe("");
    expect(await denied(grant(u.support!, t, "SUPPORT"))).toBe(true);
    expect(await denied(grant(u.moderateur!, t, "SUPPORT"))).toBe(true);
  });
  it("ces rôles sont globaux uniquement", async () => {
    const t = await mkUser(db, "recrue3");
    const err = await errorOf(
      as(
        db,
        w.u.admin,
        (q) => q("select grant_role($1,'COMPTABLE','territory',$2,'x')", [t, w.t1]),
        o,
      ),
    );
    expect(err).toMatch(/global uniquement/);
  });
});

describe("comptable", () => {
  it("lit factures, journal et export ; enregistre un paiement ; aucun réglage ni écriture hors paiement", async () => {
    expect((await act(u.comptable!, "select id from seller_invoices")).length).toBeGreaterThan(0);
    expect(
      (await act(u.comptable!, "select * from accounting_journal('2020-01-01','2100-01-01')"))
        .length,
    ).toBeGreaterThanOrEqual(0);
    const exp = (
      await act<{ accounting_export: unknown[] }>(
        u.comptable!,
        "select accounting_export('2026-11-01')",
      )
    )[0]!.accounting_export;
    expect(exp).toHaveLength(1);
    expect(
      await denied(
        act(u.comptable!, "select config_create_draft('a.b','global',null,0,now(),null,'{}','x')"),
      ),
    ).toBe(true);
    expect(await denied(act(u.comptable!, "select publisher_set('legal_name','X','t')"))).toBe(
      true,
    );
    expect(await denied(act(u.comptable!, "update seller_invoices set total_cents = 1"))).toBe(
      true,
    ); // aucun droit d'écriture
    expect(
      (await db.admin.query("select total_cents from seller_invoices where id=$1", [invoiceId]))
        .rows[0].total_cents,
    ).toBe("1190");
    expect(
      await errorOf(act(u.comptable!, "select invoice_mark_paid($1,'virement reçu')", [invoiceId])),
    ).toBe("");
    expect(
      (await db.admin.query("select status from seller_invoices where id=$1", [invoiceId])).rows[0]
        .status,
    ).toBe("paid");
  });
  it("ne voit ni commandes, ni adresses, ni produits non publics ; le journal exporté est audité", async () => {
    expect(await act(u.comptable!, "select id from orders")).toHaveLength(0);
    expect(
      await act(u.comptable!, "select id from products where status='submitted'"),
    ).toHaveLength(0);
    expect(
      (
        await db.admin.query(
          "select count(*)::int n from audit_events where action='accounting.exported'",
        )
      ).rows[0].n,
    ).toBe(1);
  });
});

describe("juriste", () => {
  it("lit contrats, retours et documents ; arbitre un litige avec motif ; publie une version de CGU", async () => {
    expect(await act(u.juriste!, "select id from order_returns")).toHaveLength(1);
    expect(
      await errorOf(act(u.juriste!, "select return_arbitrate($1,true,'')", [returnId])),
    ).toMatch(/Motif/);
    expect(
      await errorOf(
        act(u.juriste!, "select return_arbitrate($1,true,'produit non conforme')", [returnId]),
      ),
    ).toBe("");
    expect(
      (await db.admin.query("select status from order_returns where id=$1", [returnId])).rows[0]
        .status,
    ).toBe("approved");
    const sha = "a".repeat(64);
    const pub = (k: string) =>
      act<{ legal_document_publish: number }>(
        u.juriste!,
        "select legal_document_publish($1,'fr','CGU',$2,'mise à jour')",
        [k, sha],
      );
    expect((await pub("cgu"))[0]!.legal_document_publish).toBe(1);
    expect((await pub("cgu"))[0]!.legal_document_publish).toBe(2);
    expect(await denied(act(u.juriste!, "update legal_documents set title='x'"))).toBe(true);
    expect(
      (await db.admin.query("select title from legal_documents where version=1")).rows[0].title,
    ).toBe("CGU");
  });
  it("aucun accès aux finances ni aux réglages", async () => {
    expect(await act(u.juriste!, "select id from seller_invoices")).toHaveLength(0);
    expect(await denied(act(u.juriste!, "select invoice_mark_paid($1,'x')", [invoiceId]))).toBe(
      true,
    );
    expect(await denied(act(u.juriste!, "select accounting_export('2026-11-01')"))).toBe(true);
  });
  it("ni comptable, ni support, ni vendeur n'arbitrent ni ne publient les CGU", async () => {
    for (const x of [u.comptable!, u.support!, w.u.sellerA]) {
      expect(await denied(act(x, "select return_arbitrate($1,true,'x')", [returnId])), x).toBe(
        true,
      );
      expect(
        await denied(
          act(x, "select legal_document_publish('cgu','fr','x',$1,'x')", ["b".repeat(64)]),
        ),
        x,
      ).toBe(true);
    }
  });
});

describe("support client", () => {
  it("accède à une commande sur motif, avec coordonnées ; chaque accès est journalisé", async () => {
    expect(await errorOf(act(u.support!, "select support_order($1,'')", [orderId]))).toMatch(
      /Motif/,
    );
    const r = (
      await act<{ support_order: { address: { line: string } } }>(
        u.support!,
        "select support_order($1,'ticket 42')",
        [orderId],
      )
    )[0]!.support_order;
    expect(r.address.line).toBe("1 rue fictive");
    expect(
      (
        await db.admin.query(
          "select count(*)::int n from audit_events where action='support.order_viewed'",
        )
      ).rows[0].n,
    ).toBe(1);
  });
  it("ne liste pas les commandes, ne voit pas les finances ni les réglages", async () => {
    expect(await act(u.support!, "select id from orders")).toHaveLength(0);
    expect(await act(u.support!, "select id from seller_invoices")).toHaveLength(0);
    expect(await denied(act(u.support!, "select accounting_export('2026-11-01')"))).toBe(true);
    expect(await denied(act(w.u.sellerA, "select support_order($1,'x')", [orderId]))).toBe(true);
  });
});

describe("modérateur catalogue", () => {
  it("voit les produits soumis, valide, refuse avec motif et masque ; aucun droit boutique ni finances", async () => {
    expect(
      await act(u.moderateur!, "select id from products where id=$1", [productId]),
    ).toHaveLength(1);
    expect(
      await errorOf(act(u.moderateur!, "select product_set_status($1,'active','')", [productId])),
    ).toMatch(/Motif/);
    expect(
      await errorOf(
        act(u.moderateur!, "select product_set_status($1,'active','conforme')", [productId]),
      ),
    ).toBe("");
    expect(
      await errorOf(
        act(u.moderateur!, "select product_set_status($1,'archived','non conforme')", [productId]),
      ),
    ).toBe("");
    expect(await act(u.moderateur!, "select id from seller_invoices")).toHaveLength(0);
    expect(await act(u.moderateur!, "select id from orders")).toHaveLength(0);
  });
  it("support et comptable ne modèrent pas", async () => {
    const cat = (await db.admin.query("select id from categories limit 1")).rows[0].id;
    const p2 = (
      await db.admin.query(
        "insert into products (store_id, category_id, name_fr, status) values ($1,$2,'P2','submitted') returning id",
        [w.s.a1, cat],
      )
    ).rows[0].id;
    for (const x of [u.support!, u.comptable!, u.juriste!]) {
      expect(await denied(act(x, "select product_set_status($1,'active','x')", [p2])), x).toBe(
        true,
      );
    }
  });
});

describe("MFA", () => {
  it("les nouveaux rôles sont internes : sans aal2, aucun droit", async () => {
    const mfa =
      "update public.iam_settings set bool_value = $1 where key = 'mfa_required_for_internal'";
    await db.admin.query(mfa, [true]);
    try {
      const r = await as(db, u.comptable!, (q) => q("select accounting_export('2026-11-01')"), {
        aal: "aal1",
      }).catch((e: Error) => e.message);
      expect(String(r)).toMatch(/Permission/);
    } finally {
      await db.admin.query(mfa, [false]);
    }
  });
});
