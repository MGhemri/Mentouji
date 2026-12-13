"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const context = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/catalogue");
  const product = String(formData.get("product"));
  if (!UUID.test(product)) redirect(`/${locale}/catalogue`);
  const client = await serverSupabaseFromRequest();
  const back = `/${locale}/catalogue/${product}`;
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  return { client, product, back };
};

/** Question publique sur un produit ; limite quotidienne et droits appliqués par la base. */
export const askQuestion = async (formData: FormData) => {
  const { client, product, back } = await context(formData);
  const { error } = await client.rpc("product_question_ask", {
    p_product: product,
    p_question: String(formData.get("question") ?? ""),
  });
  redirect(error ? `${back}?erreur=question` : `${back}?merci=question`);
};

/** Avis vérifié : la commande livrée de l'acheteur contenant ce produit est retrouvée côté serveur ; la base revérifie tout. */
export const submitReview = async (formData: FormData) => {
  const { client, product, back } = await context(formData);
  const { data: skus } = await client.from("skus").select("id").eq("product_id", product);
  const ids = (skus ?? []).map((s) => s.id as string);
  const { data: items } = ids.length
    ? await client.from("order_items").select("order_id,orders!inner(status)").in("sku_id", ids)
    : { data: [] };
  const delivered = (items ?? []).find((i) => {
    const o = i.orders as { status?: string } | { status?: string }[] | null;
    return (Array.isArray(o) ? o[0]?.status : o?.status) === "delivered";
  });
  if (!delivered) redirect(`${back}?erreur=avis`);
  const { error } = await client.rpc("product_review_submit", {
    p_product: product,
    p_order: delivered.order_id,
    p_rating: Number(formData.get("rating")),
    p_body: String(formData.get("body") ?? ""),
  });
  redirect(error ? `${back}?erreur=avis` : `${back}?merci=avis`);
};
