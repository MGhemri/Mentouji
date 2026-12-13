import { createHmac } from "node:crypto";
import { expect, type Page } from "@playwright/test";

/** Aides communes aux parcours sur la vraie pile (TOTP RFC 6238 et création de comptes de test). */
export const API = process.env.API_URL ?? "";
export const SERVICE = process.env.SERVICE_ROLE_KEY ?? "";
export const PASSWORD = "Mdp-de-test-" + Date.now();

const base32 = (s: string): Buffer => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of s.replace(/=+$/, "").toUpperCase())
    bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
};
export const totp = (secret: string, t = Date.now()): string => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(t / 1000 / 30)));
  const h = createHmac("sha1", base32(secret)).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
};

export const createUser = async (email: string): Promise<string> => {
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
  return ((await r.json()) as { id: string }).id;
};

/** Connexion au back-office puis inscription TOTP (première fois) : retourne le secret pour les défis suivants. */
export const loginAndEnroll = async (page: Page, base: string, email: string): Promise<string> => {
  await page.goto(`${base}/fr/connexion`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button:has-text("Se connecter")');
  await page.waitForURL(`${base}/fr`);
  await page.goto(`${base}/fr/mfa`);
  await page.getByRole("button", { name: "Activer l'authentification à deux étapes" }).click();
  const secret = (await page.getByTestId("mfa-secret").innerText()).trim();
  await page.fill('input[name="code"]', totp(secret));
  await page.getByRole("button", { name: "Confirmer" }).click();
  await page.waitForURL(`${base}/fr`);
  return secret;
};
