import { expect, test } from "@playwright/test";

/**
 * Parcours d'authentification de bout en bout sur la VRAIE pile Supabase (GoTrue + PostgREST) :
 * formulaire -> Server Action -> cookie de session -> page protégée -> déconnexion -> révocation.
 * Exécuté uniquement avec E2E_STACK=1 (workflow « supabase-stack »). Comptes fictifs, aucune donnée réelle.
 */
const API = process.env.API_URL ?? "";
const SERVICE = process.env.SERVICE_ROLE_KEY ?? "";
const BASE = "http://localhost:3000";
const PASSWORD = "Mdp-de-test-" + Date.now();

const createUser = async (email: string) => {
  const r = await fetch(`${API}/auth/v1/admin/users`, {
    method: "POST",
    headers: {
      apikey: SERVICE,
      Authorization: `Bearer ${SERVICE}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }),
  });
  expect(r.status).toBe(200);
};

test.describe.configure({ mode: "serial" });

test("page protégée : anonyme redirigé vers la connexion", async ({ page }) => {
  await page.goto(`${BASE}/fr/compte`);
  await expect(page).toHaveURL(/\/fr\/connexion/);
});

test("inscription web : compte acheteur créé, puis connexion possible", async ({ page }) => {
  const email = `inscrit-${Date.now()}@example.test`;
  await page.goto(`${BASE}/fr/inscription`);
  await page.fill('input[name="name"]', "Compte de test (fictif)");
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button:has-text("Créer mon compte")');
  await expect(page).toHaveURL(/envoye=1/);
  await expect(page.getByRole("status")).toContainText("e-mail de confirmation");
  // La pile de test n'exige pas la confirmation : la connexion aboutit et le compte n'a que le rôle acheteur.
  await page.goto(`${BASE}/fr/connexion`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button:has-text("Se connecter")');
  await page.waitForURL(`${BASE}/fr`);
  await page.goto(`${BASE}/fr/compte`);
  await expect(page).toHaveURL(/\/fr\/compte/);
});

test("inscription web : mot de passe trop court refusé", async ({ page }) => {
  await page.goto(`${BASE}/fr/inscription`);
  await page.fill('input[name="name"]', "Compte de test (fictif)");
  await page.fill('input[name="email"]', `court-${Date.now()}@example.test`);
  await page.evaluate(() => document.querySelector("form")?.setAttribute("novalidate", ""));
  await page.fill('input[name="password"]', "court");
  await page.click('button:has-text("Créer mon compte")');
  await expect(page).toHaveURL(/erreur=invalide/);
});

test("mauvais mot de passe : message d'erreur, aucune session", async ({ page }) => {
  const email = `inconnu-${Date.now()}@example.test`;
  await page.goto(`${BASE}/fr/connexion`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', "faux-mot-de-passe");
  await page.click('button:has-text("Se connecter")');
  await expect(page).toHaveURL(/erreur=invalide/);
  const cookies = await page.context().cookies();
  expect(cookies.filter((c) => c.name.startsWith("sb-"))).toHaveLength(0);
});

test("connexion, cookie durci, page protégée, falsification, déconnexion et révocation", async ({
  page,
  context,
}) => {
  const email = `parcours-${Date.now()}@example.test`;
  await createUser(email);

  await page.goto(`${BASE}/fr/connexion`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button:has-text("Se connecter")');
  await page.waitForURL(`${BASE}/fr`);

  // Cookie de session : HttpOnly, SameSite=Lax, absent de document.cookie.
  const session = (await context.cookies()).filter((c) => c.name.startsWith("sb-"));
  expect(session.length).toBeGreaterThan(0);
  for (const c of session) {
    expect(c.httpOnly).toBe(true);
    expect(c.sameSite).toBe("Lax");
  }
  expect(await page.evaluate(() => document.cookie)).not.toContain("sb-");

  // Page protégée : identité vérifiée côté serveur, rôle BUYER attribué à l'inscription.
  await page.goto(`${BASE}/fr/compte`);
  await expect(page.getByTestId("account-email")).toHaveText(email);
  await expect(page.getByTestId("account-roles")).toContainText("Acheteur");

  // Rôle interne non obtenu par inscription : aucun rôle ADMIN/MANAGER/COMMERCIAL.
  await expect(page.getByTestId("account-roles")).not.toContainText("Administrateur");

  // Falsification du cookie : session refusée.
  const saved = session.map((c) => ({ ...c }));
  await context.clearCookies();
  await context.addCookies(saved.map((c) => ({ ...c, value: c.value.slice(0, -4) + "AAAA" })));
  await page.goto(`${BASE}/fr/compte`);
  await expect(page).toHaveURL(/\/fr\/connexion/);

  // Reconnexion, puis déconnexion (POST même origine, révocation globale).
  await context.clearCookies();
  await page.goto(`${BASE}/fr/connexion`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button:has-text("Se connecter")');
  await page.waitForURL(`${BASE}/fr`);
  const valid = (await context.cookies())
    .filter((c) => c.name.startsWith("sb-"))
    .map((c) => ({ ...c }));
  await page.goto(`${BASE}/fr/compte`);
  await page.click('button:has-text("Se déconnecter")');
  await expect(page).toHaveURL(/\/fr\/connexion/);
  expect((await context.cookies()).filter((c) => c.name.startsWith("sb-") && c.value)).toHaveLength(
    0,
  );

  // Révocation : le jeton volé avant la déconnexion ne donne plus accès.
  await context.addCookies(valid);
  await page.goto(`${BASE}/fr/compte`);
  await expect(page).toHaveURL(/\/fr\/connexion/);
});

test("déconnexion : refus d'une requête d'une autre origine", async ({ request }) => {
  const r = await request.post(`${BASE}/auth/signout`, {
    headers: { Origin: "https://evil.example" },
    maxRedirects: 0,
  });
  expect(r.status()).toBe(403);
});

test("limitation de débit répartie : trop de tentatives sur un compte, message dédié", async ({
  page,
}) => {
  const email = `debit-${Date.now()}@example.test`;
  // Fenêtre fixe alignée sur l'horloge : si une frontière de fenêtre tombe pendant la série, le compteur repart de zéro.
  // On continue donc jusqu'au blocage (au plus 2 × la limite + 2 tentatives) au lieu de supposer un nombre fixe.
  let blocked = false;
  for (let i = 0; i < 12 && !blocked; i++) {
    await page.goto(`${BASE}/fr/connexion`);
    await page.fill('input[name="email"]', email);
    await page.fill('input[name="password"]', "faux-" + i);
    await page.click('button:has-text("Se connecter")');
    await page.waitForURL(/erreur=/);
    blocked = /erreur=debit/.test(page.url());
  }
  expect(blocked, "le blocage par compte doit survenir").toBe(true);
});

test("candidature vendeur : formulaire -> brouillon -> soumission, sans privilège ; invisible pour un autre utilisateur", async ({
  page,
  context,
}) => {
  const login = async (email: string) => {
    await context.clearCookies();
    await page.goto(`${BASE}/fr/connexion`);
    await page.fill('input[name="email"]', email);
    await page.fill('input[name="password"]', PASSWORD);
    await page.click('button:has-text("Se connecter")');
    await page.waitForURL(`${BASE}/fr`);
  };
  const a = `cand-a-${Date.now()}@example.test`;
  const b = `cand-b-${Date.now()}@example.test`;
  await createUser(a);
  await createUser(b);
  await login(a);
  await page.goto(`${BASE}/fr/candidature`);
  await page.selectOption('select[name="type"]', "SELLER");
  await page.fill('input[name="name"]', "Coopérative de test");
  await page.click('button:has-text("Envoyer la candidature")');
  await expect(page).toHaveURL(/\/fr\/compte/);
  await expect(page.getByText("Coopérative de test")).toBeVisible();
  await expect(page.getByText("Brouillon")).toBeVisible();
  // Aucun privilège : seul le rôle d'acheteur est affiché.
  await expect(page.getByTestId("account-roles")).not.toContainText("Vendeur");
  // Justificatif : dépôt réel dans le bucket privé (métadonnées + fichier), liste, retrait ; un type non autorisé est refusé.
  await page.selectOption('select[name="kind"]', "registration");
  await page.setInputFiles('input[name="file"]', {
    name: "registre.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 justificatif de test"),
  });
  await page.click('button:has-text("Déposer le justificatif")');
  await expect(page.getByTestId("documents")).toContainText("Registre du commerce");
  await expect(page.getByTestId("documents")).toContainText("En attente");
  await page.setInputFiles('input[name="file"]', {
    name: "virus.exe",
    mimeType: "application/x-msdownload",
    buffer: Buffer.from("MZ"),
  });
  await page.click('button:has-text("Déposer le justificatif")');
  await expect(page.getByText("Dépôt impossible")).toBeVisible();
  await page.click('button:has-text("Retirer")');
  await expect(page.getByTestId("documents").locator("li")).toHaveCount(0);
  await page.setInputFiles('input[name="file"]', {
    name: "id.png",
    mimeType: "image/png",
    buffer: Buffer.from("png-de-test"),
  });
  await page.selectOption('select[name="kind"]', "identity");
  await page.click('button:has-text("Déposer le justificatif")');
  await expect(page.getByTestId("documents")).toContainText("Pièce d'identité");
  await page.click('button:has-text("Soumettre le dossier")');
  await expect(page.getByText("Soumise")).toBeVisible();
  // Un autre utilisateur ne voit pas cette candidature.
  await login(b);
  await page.goto(`${BASE}/fr/compte`);
  await expect(page.getByText("Coopérative de test")).toHaveCount(0);
  await expect(page.getByText("Aucune candidature.")).toBeVisible();
});

test("catalogue public : lisible sans compte (RLS), recherche robuste aux caractères spéciaux", async ({
  page,
}) => {
  await page.goto(`${BASE}/fr/catalogue`);
  await expect(page.getByRole("heading", { name: "Catalogue" })).toBeVisible();
  // la liste peut être vide ou contenir les produits de test d'un autre parcours : seule la lisibilité sans compte compte ici
  await expect(
    page.getByRole("list").or(page.getByText("Aucun produit publié pour le moment.")).first(),
  ).toBeAttached();
  await page.goto(`${BASE}/fr/catalogue?q=${encodeURIComponent("%,);--")}`);
  await expect(page.getByRole("heading", { name: "Catalogue" })).toBeVisible();
  await expect(page.getByText("n'est pas disponible")).toHaveCount(0);
  const r = await page.request.get(`${BASE}/fr/catalogue/not-a-uuid`);
  expect(r.status()).toBe(404);
});

test("API /v1 : catalogue public paginé, erreurs stables, identité exigée", async ({ page }) => {
  const list = await page.request.get(`${BASE}/api/v1/products?limit=5`);
  expect(list.status()).toBe(200);
  expect(list.headers()["x-request-id"]).toBeTruthy();
  const body = (await list.json()) as { data: unknown[]; meta: { limit: number } };
  expect(Array.isArray(body.data)).toBe(true);
  expect(body.meta.limit).toBe(5);
  const bad = await page.request.get(`${BASE}/api/v1/products?limit=9999`, {
    headers: { "x-request-id": "req-test-0001" },
  });
  expect(bad.status()).toBe(422);
  expect(
    ((await bad.json()) as { error: { code: string; requestId: string } }).error,
  ).toMatchObject({ code: "validation_failed", requestId: "req-test-0001" });
  expect((await page.request.get(`${BASE}/api/v1/products?sort=password`)).status()).toBe(422);
  const me = await page.request.get(`${BASE}/api/v1/me`);
  expect(me.status()).toBe(401);
  expect(me.headers()["cache-control"]).toBe("no-store");
});
