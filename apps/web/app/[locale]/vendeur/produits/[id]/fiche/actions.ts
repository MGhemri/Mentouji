"use server";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { parseDinarToCentimes } from "@mentouji/domain";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { PSTEPS, readPStep } from "./steps";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Enregistre un volet de la fiche produit (brouillon) puis passe au suivant ; droits, bornes et stock sont appliqués par la base. */
export const saveProductStep = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const product = String(formData.get("product"));
  if (!UUID.test(product)) redirect(`/${locale}/vendeur/produits`);
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const idx = PSTEPS.findIndex((s) => s.id === String(formData.get("step")));
  const base = `/${locale}/vendeur/produits/${product}/fiche`;
  if (idx < 0) redirect(`${base}?erreur=1`);
  const step = PSTEPS[idx]!;
  const here = `${base}?etape=${idx + 1}`;
  const get = (n: string) => (formData.get(n) === null ? null : String(formData.get(n)));

  if (step.id === "formats") {
    // Nouveau format avec son prix et son stock de départ (lot + DLC/DDM) : tout se fait ici, sans changer d'écran.
    const code = (get("code") ?? "").trim();
    if (code !== "") {
      const price = parseDinarToCentimes(get("price") ?? "")?.toString() ?? null;
      const weight = Number(get("weight"));
      const qty = Number(get("qty") || 0);
      const audience = String(get("audience") ?? "b2c");
      if (!price || !Number.isInteger(weight) || weight <= 0 || !Number.isInteger(qty) || qty < 0)
        redirect(`${here}&erreur=1`);
      if (!["b2c", "b2b", "both"].includes(audience)) redirect(`${here}&erreur=1`);
      const { data: sku, error } = await client.rpc("sku_upsert", {
        p_product: product,
        p_code: code,
        p_unit: (get("unit") ?? "unité").trim() || "unité",
        p_net_weight_g: weight,
        p_price_cents: price,
        p_audience: audience,
      });
      if (error || typeof sku !== "string") redirect(`${here}&erreur=1`);
      if (qty > 0) {
        const bb = get("best_before") ?? "";
        const { error: stockError } = await client.rpc("stock_adjust", {
          p_sku: sku,
          p_lot_code: (get("lot") ?? "").trim() || "L1",
          p_delta: qty,
          p_best_before: /^\d{4}-\d{2}-\d{2}$/.test(bb) ? bb : null,
          p_reason: "stock initial (création de la fiche)",
        });
        if (stockError) redirect(`${here}&erreur=1`);
      }
    }
  }
  if (step.id === "famille") {
    // Une valeur par attribut de la famille ; la base vérifie le type et le droit (valeur vide = effacée).
    for (const [key, val] of formData.entries()) {
      if (!key.startsWith("attr_") || !UUID.test(key.slice(5))) continue;
      const { error } = await client.rpc("product_attribute_set", {
        p_product: product,
        p_attribute: key.slice(5),
        p_value: String(val),
      });
      if (error) redirect(`${here}&erreur=1`);
    }
  }
  const values = step.fields.length > 0 ? readPStep(step, get) : {};
  if (!values) redirect(`${here}&erreur=1`);
  if (step.id === "publier") {
    const { error } = await client.rpc("product_set_status", {
      p_product: product,
      p_to: "submitted",
      p_reason: null,
    });
    redirect(error ? `${here}&erreur=1` : `${base}?etape=${idx + 1}&envoye=1`);
  }
  const { error } = await client.rpc("product_details_save", {
    p_product: product,
    p_patch: values,
    p_step: step.id,
  });
  if (error) redirect(`${here}&erreur=1`);
  redirect(`${base}?etape=${Math.min(idx + 2, PSTEPS.length)}`);
};

const PHOTO_MIMES = ["image/jpeg", "image/png", "image/webp"];
const PHOTO_KINDS = ["main", "label", "extra"];

/** Ajout d'une photo : enregistrement d'abord (la politique de stockage le vérifie), puis envoi dans le bucket des produits. */
export const uploadProductPhoto = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const product = String(formData.get("product"));
  if (!UUID.test(product)) redirect(`/${locale}/vendeur/produits`);
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const back = `/${locale}/vendeur/produits/${product}/fiche?etape=1`;
  const file = formData.get("file");
  const kind = String(formData.get("kind"));
  if (
    !(file instanceof File) ||
    file.size === 0 ||
    !PHOTO_MIMES.includes(file.type) ||
    !PHOTO_KINDS.includes(kind)
  )
    redirect(`${back}&erreur=1`);
  const id = randomUUID();
  const reg = await client.rpc("product_photo_register", {
    p_product: product,
    p_id: id,
    p_kind: kind,
    p_mime: file.type,
    p_size: file.size,
  });
  if (reg.error) redirect(`${back}&erreur=1`);
  const up = await client.storage
    .from("produits")
    .upload(`${product}/${id}`, new Uint8Array(await file.arrayBuffer()), {
      contentType: file.type,
    });
  if (up.error) {
    await client.rpc("product_photo_remove", { p_photo: id });
    redirect(`${back}&erreur=1`);
  }
  redirect(back);
};

export const removeProductPhoto = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const product = String(formData.get("product"));
  const photo = String(formData.get("photo"));
  if (!UUID.test(product) || !UUID.test(photo)) redirect(`/${locale}/vendeur/produits`);
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  await client.storage.from("produits").remove([`${product}/${photo}`]);
  await client.rpc("product_photo_remove", { p_photo: photo });
  redirect(`/${locale}/vendeur/produits/${product}/fiche?etape=1`);
};
