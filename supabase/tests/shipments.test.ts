import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, denied, errorOf, mkMember, mkOrg, mkUser, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Expédition par un prestataire Logistics : affectation administrée, progression, isolation, couplage avec la commande. Données fictives. */
let db: Db;
let w: World;
let provider: string;
let provider2: string;
let op1: string;
let op2: string;
let order: string;
let shipment: string;
const adm = { commit: true, aal: "aal2" } as const;
const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
  as(db, u, (q) => q<Record<string, string>>(sql, params), opts);

const mkOrder = async (status = "preparing") =>
  (
    await db.admin.query(
      "insert into orders (buyer_id, store_id, status, total_cents, address) values ($1,$2,$3,1000,'{}') returning id",
      [w.u.buyer1, w.s.a1, status],
    )
  ).rows[0].id as string;

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  const orgL = await mkOrg(db, "LOGISTICS", "Prestataire fictif 1", w.t1);
  const orgL2 = await mkOrg(db, "LOGISTICS", "Prestataire fictif 2", w.t2);
  op1 = await mkUser(db, "shipop1");
  op2 = await mkUser(db, "shipop2");
  await mkMember(db, op1, orgL);
  await mkMember(db, op2, orgL2);
  for (const [u, o] of [
    [op1, orgL],
    [op2, orgL2],
  ] as const)
    await act(
      w.u.admin,
      "select grant_role($1,'LOGISTICS_OPERATOR','organization',$2,'t')",
      [u, o],
      adm,
    );
  provider = (
    await act(w.u.admin, "select logistics_upsert_provider($1,'P1','active','t') id", [orgL], adm)
  )[0]!.id!;
  provider2 = (
    await act(w.u.admin, "select logistics_upsert_provider($1,'P2','active','t') id", [orgL2], adm)
  )[0]!.id!;
  order = await mkOrder();
});
afterAll(async () => db.drop());

describe("expédition Logistics", () => {
  it("seule l'administration affecte, vers un prestataire actif, une commande prête, avec motif", async () => {
    expect(
      await denied(act(w.u.sellerA, "select shipment_assign($1,$2,'t')", [order, provider])),
    ).toBe(true);
    expect(await denied(act(op1, "select shipment_assign($1,$2,'t')", [order, provider]))).toBe(
      true,
    );
    expect(
      await errorOf(act(w.u.admin, "select shipment_assign($1,$2,'')", [order, provider], adm)),
    ).toMatch(/Motif/);
    expect(
      await errorOf(
        act(
          w.u.admin,
          "select shipment_assign($1,$2,'t')",
          [await mkOrder("paid_simulated"), provider],
          adm,
        ),
      ),
    ).toMatch(/prête/);
    await db.admin.query("update logistics_providers set status='suspended' where id=$1", [
      provider2,
    ]);
    expect(
      await errorOf(act(w.u.admin, "select shipment_assign($1,$2,'t')", [order, provider2], adm)),
    ).toMatch(/inactif/);
    await db.admin.query("update logistics_providers set status='active' where id=$1", [provider2]);
    shipment = (
      await act(w.u.admin, "select shipment_assign($1,$2,'dispatch') id", [order, provider], adm)
    )[0]!.id!;
    expect(
      await denied(
        act(w.u.admin, "select shipment_assign($1,$2,'doublon')", [order, provider], adm),
      ),
    ).toBe(true);
  });
  it("seul le prestataire affecté fait avancer l'expédition, pas à pas ; échec avec motif", async () => {
    expect(
      await denied(act(op2, "select shipment_set_status($1,'picked_up',null)", [shipment])),
    ).toBe(true);
    expect(
      await denied(act(w.u.sellerA, "select shipment_set_status($1,'picked_up',null)", [shipment])),
    ).toBe(true);
    expect(
      await errorOf(act(op1, "select shipment_set_status($1,'delivered',null)", [shipment])),
    ).toMatch(/interdite/);
    await act(op1, "select shipment_set_status($1,'picked_up','colis pris')", [shipment]);
    expect(
      (await db.admin.query("select status from orders where id=$1", [order])).rows[0].status,
    ).toBe("shipped");
    await act(op1, "select shipment_set_status($1,'in_transit',null)", [shipment]);
    await act(op1, "select shipment_set_status($1,'delivered','remis')", [shipment]);
    expect(
      (await db.admin.query("select status from orders where id=$1", [order])).rows[0].status,
    ).toBe("delivered");
    expect(
      await errorOf(act(op1, "select shipment_set_status($1,'in_transit',null)", [shipment])),
    ).toMatch(/interdite/);
  });
  it("un échec de livraison exige un motif", async () => {
    const o2 = await mkOrder();
    const s2 = (
      await act(w.u.admin, "select shipment_assign($1,$2,'dispatch') id", [o2, provider], adm)
    )[0]!.id!;
    await act(op1, "select shipment_set_status($1,'picked_up',null)", [s2]);
    await act(op1, "select shipment_set_status($1,'in_transit',null)", [s2]);
    expect(await errorOf(act(op1, "select shipment_set_status($1,'failed',' ')", [s2]))).toMatch(
      /Motif/,
    );
    await act(op1, "select shipment_set_status($1,'failed','destinataire absent')", [s2]);
    expect(
      (await db.admin.query("select status from orders where id=$1", [o2])).rows[0].status,
    ).toBe("shipped");
  });
  it("le vendeur ne pilote plus expédiée/livrée une fois l'expédition affectée", async () => {
    const o3 = await mkOrder();
    await act(w.u.admin, "select shipment_assign($1,$2,'dispatch') id", [o3, provider], adm);
    expect(
      await errorOf(act(w.u.sellerA, "select order_set_status($1,'shipped',null)", [o3])),
    ).toMatch(/expédition/);
  });
  it("visibilité : acheteur, boutique et prestataire concerné ; ni l'autre prestataire, ni un autre acheteur, ni l'anonyme", async () => {
    const see = (u: string | null) =>
      as(db, u, (q) => q("select id from shipments where id=$1", [shipment]).catch(() => []));
    expect(await see(w.u.buyer1)).toHaveLength(1);
    expect(await see(w.u.sellerA)).toHaveLength(1);
    expect(await see(op1)).toHaveLength(1);
    expect(await see(w.u.buyer2)).toHaveLength(0);
    expect(await see(op2)).toHaveLength(0);
    expect(await see(w.u.sellerB)).toHaveLength(0);
    expect(await see(null)).toHaveLength(0);
    const ev = await as(db, w.u.buyer1, (q) =>
      q("select status from shipment_events where shipment_id=$1 order by id", [shipment]),
    );
    expect(ev.map((e) => (e as { status: string }).status)).toEqual([
      "assigned",
      "picked_up",
      "in_transit",
      "delivered",
    ]);
  });
  it("l'historique d'expédition est immuable", async () => {
    expect(await denied(db.admin.query("update shipment_events set note='x'"))).toBe(true);
  });
});
