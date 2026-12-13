import { invoicePdf } from "@mentouji/domain";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

// Facture PDF d'une facture de mon organisation. Le contrôle d'accès est celui de la base (RLS : org.read).
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ locale: string; id: string }> },
) {
  const { id } = await params;
  if (!readPublicEnv() || !/^[0-9a-f-]{36}$/i.test(id))
    return new Response("Introuvable", { status: 404 });
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    return new Response("Non connecté", { status: 401 });
  const { data: inv } = await client
    .from("seller_invoices")
    .select(
      "number,period,amount_cents,vat_cents,total_cents,status,publisher,issued_at,due_at,organization_id",
    )
    .eq("id", id)
    .maybeSingle();
  if (!inv) return new Response("Introuvable", { status: 404 });
  const { data: org } = await client
    .from("organizations")
    .select("name")
    .eq("id", inv.organization_id)
    .maybeSingle();
  const publisher = Object.fromEntries(
    Object.entries((inv.publisher ?? {}) as Record<string, unknown>).map(([k, v]) => [
      k,
      String(v ?? ""),
    ]),
  );
  const pdf = invoicePdf({
    number: inv.number,
    period: inv.period,
    issuedAt: inv.issued_at,
    dueAt: inv.due_at,
    status: inv.status,
    organizationName: org?.name ?? "",
    publisher,
    amountCents: Number(inv.amount_cents),
    vatCents: Number(inv.vat_cents),
    totalCents: Number(inv.total_cents),
  });
  return new Response(pdf as BodyInit, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${inv.number}.pdf"`,
      "cache-control": "private, no-store",
    },
  });
}
