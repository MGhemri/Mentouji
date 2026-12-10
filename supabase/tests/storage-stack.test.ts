import { createHash, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Stockage privé des justificatifs sur la VRAIE pile (Storage inclus) : bucket non public, écriture seulement
 * pour un document enregistré par son auteur, lecture limitée à l'organisation, refus inter-organisations et anonyme.
 * Exécuté seulement si API_URL / ANON_KEY / SERVICE_ROLE_KEY sont définis (job CI `supabase-stack`).
 */
const { API_URL, ANON_KEY, SERVICE_ROLE_KEY } = process.env;
const enabled = Boolean(API_URL && ANON_KEY && SERVICE_ROLE_KEY);

type Actor = { id: string; email: string; client: SupabaseClient; org: string };

describe.skipIf(!enabled)("Stockage privé des justificatifs (pile réelle)", () => {
  const admin = () => createClient(API_URL!, SERVICE_ROLE_KEY!);
  const pdf = new TextEncoder().encode("%PDF-1.4 justificatif de test");
  const sha = createHash("sha256").update(pdf).digest("hex");
  let a: Actor;
  let b: Actor;
  let docA: string;

  const mk = async (tag: string): Promise<Actor> => {
    const email = `stor-${tag}-${randomUUID().slice(0, 8)}@example.test`;
    const password = `Mj-${randomUUID()}`;
    const { data, error } = await admin().auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    expect(error).toBeNull();
    const client = createClient(API_URL!, ANON_KEY!, { auth: { persistSession: false } });
    expect((await client.auth.signInWithPassword({ email, password })).error).toBeNull();
    const { data: org, error: e2 } = await client.rpc("organization_apply", {
      p_type: "SELLER",
      p_name: `Org ${tag} ${randomUUID().slice(0, 6)}`,
      p_territory: null,
    });
    expect(e2).toBeNull();
    return { id: data.user!.id, email, client, org: org as string };
  };

  beforeAll(async () => {
    a = await mk("a");
    b = await mk("b");
    docA = randomUUID();
    const { error } = await a.client.rpc("document_register", {
      p_org: a.org,
      p_kind: "registration",
      p_id: docA,
      p_mime: "application/pdf",
      p_size: pdf.byteLength,
      p_sha256: sha,
    });
    expect(error).toBeNull();
  });

  afterAll(async () => {
    const { data } = await admin().auth.admin.listUsers({ perPage: 1000 });
    for (const u of data.users.filter((x) => x.email?.startsWith("stor-")))
      await admin().auth.admin.deleteUser(u.id);
  });

  it("le bucket des dossiers existe et n'est pas public", async () => {
    const { data, error } = await admin().storage.getBucket("dossiers");
    expect(error).toBeNull();
    expect(data?.public).toBe(false);
  });

  it("le propriétaire téléverse son document enregistré, puis le relit", async () => {
    const path = `${a.org}/${docA}`;
    const up = await a.client.storage
      .from("dossiers")
      .upload(path, pdf, { contentType: "application/pdf" });
    expect(up.error).toBeNull();
    const down = await a.client.storage.from("dossiers").download(path);
    expect(down.error).toBeNull();
    expect(down.data?.size).toBe(pdf.byteLength);
  });

  it("une autre organisation ne peut ni lire ni écraser le document", async () => {
    const path = `${a.org}/${docA}`;
    expect((await b.client.storage.from("dossiers").download(path)).error).not.toBeNull();
    const over = await b.client.storage
      .from("dossiers")
      .upload(path, pdf, { contentType: "application/pdf", upsert: true });
    expect(over.error).not.toBeNull();
  });

  it("téléverser un chemin non enregistré est refusé, même dans sa propre organisation", async () => {
    const up = await a.client.storage
      .from("dossiers")
      .upload(`${a.org}/${randomUUID()}`, pdf, { contentType: "application/pdf" });
    expect(up.error).not.toBeNull();
  });

  it("anonyme : lecture refusée et URL publique inopérante", async () => {
    const anon = createClient(API_URL!, ANON_KEY!, { auth: { persistSession: false } });
    expect((await anon.storage.from("dossiers").download(`${a.org}/${docA}`)).error).not.toBeNull();
    const url = anon.storage.from("dossiers").getPublicUrl(`${a.org}/${docA}`).data.publicUrl;
    expect((await fetch(url)).status).not.toBe(200);
  });
});
