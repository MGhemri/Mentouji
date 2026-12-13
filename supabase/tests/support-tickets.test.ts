import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, mkUser, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Tickets de support : ouverture, réponses du support, isolation, clôture. Données fictives. */
let db: Db;
let w: World;
let support: string;
let ticket: string;
const adm = { commit: true, aal: "aal2" } as const;
const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
  as(db, u, (q) => q<Record<string, string>>(sql, params), opts);

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  support = await mkUser(db, "supportagent");
  await act(w.u.admin, "select grant_role($1,'SUPPORT','global',null,'t')", [support], adm);
});
afterAll(async () => db.drop());

describe("tickets de support", () => {
  it("tout compte ouvre un ticket ; une commande étrangère est refusée", async () => {
    ticket = (
      await act(
        w.u.buyer1,
        "select ticket_open('Colis non reçu','Bonjour, ma commande n''est pas arrivée.',null) id",
      )
    )[0]!.id!;
    const foreign = (
      await db.admin.query(
        "insert into orders (buyer_id, store_id, status, total_cents, address) values ($1,$2,'preparing',1000,'{}') returning id",
        [w.u.buyer2, w.s.a1],
      )
    ).rows[0].id as string;
    expect(
      await errorOf(act(w.u.buyer1, "select ticket_open('Sujet valide','Message',$1)", [foreign])),
    ).toMatch(/Commande inconnue/);
    expect(await errorOf(act(w.u.buyer1, "select ticket_open('ab','Message',null)"))).not.toBe("");
  });
  it("isolation : le demandeur et le support voient le ticket, pas un autre compte", async () => {
    const seen = async (u: string) => (await act(u, "select id from support_tickets")).length;
    expect(await seen(w.u.buyer1)).toBe(1);
    expect(await seen(support)).toBe(1);
    expect(await seen(w.u.buyer2)).toBe(0);
    expect(await seen(w.u.sellerA)).toBe(0);
    expect(await errorOf(act(w.u.buyer2, "select ticket_reply($1,'intrus')", [ticket]))).toMatch(
      /Droit requis/,
    );
  });
  it("le support répond (statut en attente), le demandeur relance, messages immuables, clôture", async () => {
    await act(support, "select ticket_reply($1,'Nous vérifions auprès du transporteur.')", [
      ticket,
    ]);
    expect(
      (await db.admin.query("select status from support_tickets where id=$1", [ticket])).rows[0]
        .status,
    ).toBe("pending");
    await act(w.u.buyer1, "select ticket_reply($1,'Merci, j''attends.')", [ticket]);
    expect(
      (await db.admin.query("select status from support_tickets where id=$1", [ticket])).rows[0]
        .status,
    ).toBe("open");
    const msgs = (
      await db.admin.query("select staff from ticket_messages where ticket_id=$1 order by id", [
        ticket,
      ])
    ).rows.map((r) => r.staff);
    expect(msgs).toEqual([false, true, false]);
    expect(
      await errorOf(
        db.admin
          .query("update ticket_messages set body='x' where ticket_id=$1", [ticket])
          .then(() => ""),
      ),
    ).not.toBe("");
    await act(w.u.buyer1, "select ticket_close($1)", [ticket]);
    expect(await errorOf(act(support, "select ticket_reply($1,'tard')", [ticket]))).toMatch(/clos/);
  });
});
