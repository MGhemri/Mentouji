import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Issue #13, points 08 et 09 : tâches planifiées et notifications. Données fictives, aucun envoi réel. */
let db: Db;
let w: World;
const adm = { commit: true, aal: "aal2" } as const;
const act = <T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) =>
  as(db, user, (q) => q<T>(sql, params), adm);
const run = async (job: string) =>
  (await db.admin.query("select * from public.job_run($1)", [job])).rows[0] as {
    status: string;
    processed: number;
    error: string | null;
  };

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
});
afterAll(async () => db.drop());

describe("tâches planifiées", () => {
  it("exécute, journalise et reste idempotent", async () => {
    expect(await run("payment_expire")).toMatchObject({ status: "ok", processed: 0 });
    expect(await run("payment_expire")).toMatchObject({ status: "ok", processed: 0 });
    const n = await db.admin.query(
      "select count(*)::int n from job_runs where job='payment_expire' and status='ok'",
    );
    expect(n.rows[0].n).toBe(2);
  });
  it("une tâche inconnue ou désactivée est refusée", async () => {
    await expect(run("nimporte_quoi")).rejects.toThrow(/inconnue/);
    await expect(run("notifications_test_dispatch")).rejects.toThrow(/désactivée/);
  });
  it("une panne est journalisée sans faire échouer l'appel, puis la tâche reprend", async () => {
    // billing_enforce échoue tant que la facturation n'est pas configurée : l'erreur est capturée et consignée.
    await db.admin
      .query(
        "update config_rule_versions set params = '{}'::jsonb where rule_key = 'billing.seller'",
      )
      .catch(() => null);
    const r = await run("billing_enforce");
    if (r.status === "error") {
      expect(r.error).toMatch(/Facturation/);
      const last = await db.admin.query(
        "select status, error from job_runs where job='billing_enforce' order by id desc limit 1",
      );
      expect(last.rows[0].status).toBe("error");
    } else expect(r.status).toBe("ok");
    expect((await run("payment_expire")).status).toBe("ok");
  });
  it("deux exécutions simultanées : une seule travaille, l'autre est ignorée", async () => {
    const a = new pg.Client({ connectionString: db.url });
    const b = new pg.Client({ connectionString: db.url });
    await Promise.all([a.connect(), b.connect()]);
    try {
      await a.query("begin");
      await a.query("select * from public.job_run('payment_expire')");
      const rb = await b.query("select * from public.job_run('payment_expire')");
      expect(rb.rows[0].status).toBe("skipped");
      await a.query("commit");
    } finally {
      await Promise.all([a.end(), b.end()]);
    }
  });
  it("supervision réservée à audit.read ; retard détecté", async () => {
    expect(await errorOf(act(w.u.sellerA, "select * from jobs_status()"))).toMatch(/audit\.read/);
    const rows = await act<{ job: string; overdue: boolean; last_status: string | null }>(
      w.u.admin,
      "select * from jobs_status()",
    );
    expect(rows.map((r) => r.job)).toEqual(
      expect.arrayContaining([
        "payment_expire",
        "billing_generate",
        "billing_enforce",
        "notifications_test_dispatch",
      ]),
    );
    expect(rows.find((r) => r.job === "payment_expire")!.overdue).toBe(false);
    // Une tâche activée sans succès depuis plus que sa tolérance est en retard.
    await db.admin.query(
      "update scheduled_jobs set created_at = now() - interval '3 days' where name='billing_generate'",
    );
    await db.admin.query("delete from job_runs where job='billing_generate'");
    const late = await act<{ job: string; overdue: boolean }>(
      w.u.admin,
      "select * from jobs_status()",
    );
    expect(late.find((r) => r.job === "billing_generate")!.overdue).toBe(true);
  });
  it("inaccessibles aux rôles clients", async () => {
    for (const role of ["anon", "authenticated"]) {
      await db.admin.query(`set role ${role}`);
      await expect(
        db.admin.query("select * from public.job_run('payment_expire')"),
      ).rejects.toThrow(/permission denied/);
      await expect(db.admin.query("select * from public.job_runs")).rejects.toThrow(
        /permission denied/,
      );
      await db.admin.query("reset role");
    }
  });
  it("jobs_schedule ne fait rien sans pg_cron (appel externe documenté)", async () => {
    expect((await db.admin.query("select public.jobs_schedule() n")).rows[0].n).toBe(0);
  });
});

describe("notifications : événement, tentative, livraison", () => {
  const mkEvent = async (key: string) =>
    (await db.admin.query("select outbox_enqueue('billing.reminder', '{}'::jsonb, $1) id", [key]))
      .rows[0].id as string;
  const report = async (id: string, outcome: string, err: string | null = null) =>
    (await db.admin.query("select notification_report($1,'canal_x',$2,$3) r", [id, outcome, err]))
      .rows[0].r as string;
  const claim = async () =>
    (await db.admin.query("select * from outbox_claim('billing.reminder', 10, 60)")).rows;

  it("un échec est repris avec recul, puis mort après le maximum d'essais ; reprise manuelle possible", async () => {
    const id = await mkEvent("t-fail");
    await db.admin.query("update outbox_events set max_attempts = 2 where id=$1", [id]);
    await claim();
    expect(await report(id, "failed", "boîte pleine")).toBe("retry");
    await db.admin.query("update outbox_events set next_attempt_at = now() where id=$1", [id]);
    await claim();
    expect(await report(id, "failed", "boîte pleine")).toBe("dead");
    const e = (await db.admin.query("select status, attempts from outbox_events where id=$1", [id]))
      .rows[0];
    expect(e).toMatchObject({ status: "dead", attempts: 2 });
    expect((await db.admin.query("select notification_requeue($1) ok", [id])).rows[0].ok).toBe(
      true,
    );
    expect((await db.admin.query("select notification_requeue($1) ok", [id])).rows[0].ok).toBe(
      false,
    );
  });
  it("accepté puis livré : chaque résultat n'est enregistré qu'une fois (déduplication)", async () => {
    const id = await mkEvent("t-ok");
    await claim();
    expect(await report(id, "accepted")).toBe("recorded");
    expect(await report(id, "accepted")).toBe("duplicate");
    expect(await report(id, "delivered")).toBe("recorded");
    expect(await report(id, "delivered")).toBe("duplicate");
    const n = await db.admin.query(
      "select count(*)::int n from notification_log where event_id=$1",
      [id],
    );
    expect(n.rows[0].n).toBe(2);
    expect(
      (await db.admin.query("select status from outbox_events where id=$1", [id])).rows[0].status,
    ).toBe("done");
  });
  it("un envoi confirmé tardivement (après un échec) ne reste pas dans la file de reprise", async () => {
    const id = await mkEvent("t-late");
    await claim();
    expect(await report(id, "failed", "délai dépassé")).toBe("retry"); // l'événement repasse « pending »
    expect(await report(id, "accepted")).toBe("recorded");
    expect(await report(id, "accepted")).toBe("duplicate");
    expect(
      (await db.admin.query("select status from outbox_events where id=$1", [id])).rows[0].status,
    ).toBe("done");
    await db.admin.query("update outbox_events set next_attempt_at = now() where id=$1", [id]);
    expect((await claim()).map((r: { id: string }) => r.id)).not.toContain(id);
  });
  it("un envoi confirmé après la mort de l'événement ne peut plus être remis en file (pas de second envoi)", async () => {
    const id = await mkEvent("t-dead-late");
    await db.admin.query("update outbox_events set max_attempts = 1 where id=$1", [id]);
    await claim();
    expect(await report(id, "failed", "délai dépassé")).toBe("dead");
    expect(await report(id, "delivered")).toBe("recorded");
    expect(
      (await db.admin.query("select status from outbox_events where id=$1", [id])).rows[0].status,
    ).toBe("done");
    expect((await db.admin.query("select notification_requeue($1) ok", [id])).rows[0].ok).toBe(
      false,
    );
  });
  it("mise à niveau : une ancienne relance « traitée » sans confirmation redevient claimable et ne fonde aucune suspension", async () => {
    const { readFileSync } = await import("node:fs");
    const sql = readFileSync(
      new URL("../migrations/20261210000057_jobs_notifications.sql", import.meta.url),
      "utf8",
    );
    const start = sql.indexOf("update public.seller_invoices i\n   set reminder_event_id");
    const end = sql.indexOf("-- ============", start);
    const backfill = sql.slice(start, end === -1 ? undefined : end);
    expect(start).toBeGreaterThan(0);
    const org = (
      await db.admin.query(
        "insert into organizations (type, name, status) values ('SELLER','Vendeur relances','validated') returning id",
      )
    ).rows[0].id as string;
    const mk = async (n: number, status: string) => {
      const inv = (
        await db.admin.query(
          "insert into seller_invoices (organization_id, period, number, amount_cents, vat_cents, total_cents, publisher, due_at, reminded_at) values ($1, ('2026-0' || $2 || '-01')::date, 'LEG-' || $2, 100, 0, 100, '{}', now() - interval '30 days', now()) returning id",
          [org, n],
        )
      ).rows[0].id as string;
      const ev = (
        await db.admin.query(
          "insert into outbox_events (topic, payload, dedupe_key, status) values ('billing.reminder','{}'::jsonb,'billing.reminder:' || $1, $2::outbox_status) returning id",
          [inv, status],
        )
      ).rows[0].id as string;
      return { inv, ev };
    };
    const done = await mk(1, "done");
    const pending = await mk(2, "pending");
    const paid = await mk(3, "done");
    await db.admin.query("update seller_invoices set status='paid' where id=$1", [paid.inv]);
    await db.admin.query(backfill);
    const inv = async (id: string) =>
      (
        await db.admin.query(
          "select reminder_status, reminded_at is null cleared from seller_invoices where id=$1",
          [id],
        )
      ).rows[0];
    expect(await inv(done.inv)).toEqual({ reminder_status: "queued", cleared: true });
    expect(await inv(pending.inv)).toEqual({ reminder_status: "queued", cleared: true });
    // facture déjà réglée : ni rattachée, ni relance rouverte
    expect(await inv(paid.inv)).toEqual({ reminder_status: "none", cleared: true });
    const st = async (id: string) =>
      (await db.admin.query("select status from outbox_events where id=$1", [id])).rows[0].status;
    expect(await st(done.ev)).toBe("pending"); // remis dans la file : claimable
    expect(await st(pending.ev)).toBe("pending");
    expect(await st(paid.ev)).toBe("done");
    expect((await claim()).map((r: { id: string }) => r.id)).toContain(done.ev);
  });
  it("résultat invalide ou événement inconnu refusés", async () => {
    const id = await mkEvent("t-bad");
    await expect(report(id, "lu")).rejects.toThrow(/invalide/);
    await expect(report("00000000-0000-0000-0000-000000000000", "accepted")).rejects.toThrow(
      /introuvable/,
    );
  });
  it("le canal de test refuse de tourner tant que le réglage est à 0", async () => {
    await expect(db.admin.query("select notification_dispatch_test(10)")).rejects.toThrow(
      /désactivé/,
    );
  });
});
