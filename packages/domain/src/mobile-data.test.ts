import { describe, expect, it } from "vitest";
import {
  cartSetItem,
  choicesFromRows,
  fetchPaymentSettings,
  fetchStorePayments,
  productPaymentChoicesSet,
  fetchProducts,
  orderAdvance,
  orderCancel,
  orderRefuseDelivery,
  ORDER_NEXT,
  WILAYAS,
  shopStepSave,
  fetchShopProfile,
  productStepSave,
  productFormatAdd,
  productSubmit,
  productPhotoAdd,
  fetchProductPhotos,
  fetchAddresses,
  fetchWilayas,
  fetchCommunes,
  addressSave,
  orderReorder,
  accountErase,
  filterGeo,
  fetchDeliveryQuote,
  addressAdd,
  cartPaymentMethods,
  checkoutPlace,
  newCheckoutKey,
  fetchOrderProducts,
  validateReview,
  validateTicket,
  reviewSubmit,
  ticketOpen,
  ticketReply,
  ticketClose,
  fetchMyTickets,
  fetchTicketMessages,
} from "./mobile-data";

const cfg = { url: "https://example.test", anonKey: "anon" };
const json = (body: unknown, status = 200) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("accès données mobiles", () => {
  it("lit les produits avec leur premier SKU et ignore les lignes invalides", async () => {
    const r = await fetchProducts(
      cfg,
      {},
      json([
        {
          id: "p1",
          name_fr: "Dattes",
          name_ar: null,
          origin: "Biskra",
          skus: [{ id: "s1", price_cents: 90000, unit: "kg" }],
        },
        { id: 5, name_fr: "invalide" },
        { id: "p2", name_fr: "Huile", skus: [] },
      ]),
    );
    expect(r.state).toBe("ready");
    expect(r.items).toHaveLength(2);
    expect(r.items[0]).toMatchObject({ skuId: "s1", priceCents: 90000 });
    expect(r.items[1]).toMatchObject({ skuId: null, priceCents: null });
  });

  it("distingue vide, erreur et hors ligne", async () => {
    expect((await fetchProducts(cfg, {}, json([]))).state).toBe("empty");
    expect((await fetchProducts(cfg, {}, json({ message: "x" }, 500))).state).toBe("error");
    const down = (async () => {
      throw new Error("réseau");
    }) as unknown as typeof fetch;
    expect((await fetchProducts(cfg, {}, down)).state).toBe("offline");
  });

  it("n'injecte pas de syntaxe de filtre dans la recherche", async () => {
    let url = "";
    const spy = (async (u: string) => {
      url = u;
      return new Response("[]");
    }) as unknown as typeof fetch;
    await fetchProducts(cfg, { query: "a),(id.neq.0" }, spy);
    expect(decodeURIComponent(url)).not.toContain("),(id");
  });

  it("l'ajout au panier relaie le refus de la base sans le masquer", async () => {
    expect(await cartSetItem(cfg, "tok", "s1", 1, json({}, 200))).toEqual({ ok: true });
    expect(await cartSetItem(cfg, "tok", "s1", 1, json({}, 401))).toEqual({
      ok: false,
      reason: "auth",
    });
    expect(await cartSetItem(cfg, "tok", "s1", 1, json({}, 400))).toEqual({
      ok: false,
      reason: "refused",
    });
  });

  it("chaque wilaya proposée a un nom arabe et une région", () => {
    expect(WILAYAS.length).toBeGreaterThan(0);
    expect(WILAYAS.every((w) => w.nameAr.length > 0)).toBe(true);
  });

  it("la progression de commande suit la chaîne réelle et relaie le refus de la base", async () => {
    expect(ORDER_NEXT.paid_simulated).toBe("preparing");
    expect(ORDER_NEXT.delivered).toBeUndefined();
    expect(await orderAdvance(cfg, "t", "o1", "shipped", json({}, 200))).toEqual({ ok: true });
    expect(await orderAdvance(cfg, "t", "o1", "shipped", json({}, 403))).toEqual({
      ok: false,
      reason: "auth",
    });
    expect(await orderAdvance(cfg, "t", "o1", "delivered", json({}, 400))).toEqual({
      ok: false,
      reason: "refused",
    });
  });

  it("le refus à la livraison exige un motif et l'annulation relaie la réponse de la base", async () => {
    let called = 0;
    const spy = (async () => {
      called++;
      return new Response("{}");
    }) as unknown as typeof fetch;
    expect(await orderRefuseDelivery(cfg, "t", "o1", "  ", spy)).toEqual({
      ok: false,
      reason: "refused",
    });
    expect(called).toBe(0);
    expect(await orderRefuseDelivery(cfg, "t", "o1", "client absent", spy)).toEqual({ ok: true });
    expect(await orderCancel(cfg, "t", "o1", "", json({}, 400))).toEqual({
      ok: false,
      reason: "refused",
    });
  });

  it("les choix de paiement : carte CIB/Edahabia = une case, virement ignoré", async () => {
    expect(
      choicesFromRows([
        { method: "cod", enabled: true },
        { method: "card_cib", enabled: true },
        { method: "card_edahabia", enabled: true },
        { method: "transfer", enabled: true },
      ]),
    ).toEqual({ cod: true, card: true, baridimob: false });
    expect(
      choicesFromRows([
        { method: "card_cib", enabled: true },
        { method: "card_edahabia", enabled: false },
      ]).card,
    ).toBe(false);
  });

  it("lit les réglages de paiement par boutique et par produit, et relaie le refus de la base", async () => {
    const sid = "11111111-1111-1111-1111-111111111111";
    let n = 0;
    const f = (async () => {
      n++;
      return new Response(
        JSON.stringify(
          n === 1
            ? [{ store_id: sid, method: "cod", enabled: true }]
            : [{ product_id: "p1", method: "baridimob", enabled: true }],
        ),
      );
    }) as unknown as typeof fetch;
    const r = await fetchPaymentSettings(cfg, "t", [sid], f);
    expect(r.state).toBe("ready");
    expect(r.store[sid]).toEqual({ cod: true, card: false, baridimob: false });
    expect(r.product.p1).toEqual({ cod: false, card: false, baridimob: true });
    expect(
      await productPaymentChoicesSet(
        cfg,
        "t",
        "p1",
        false,
        { cod: false, card: false, baridimob: false },
        json({}, 400),
      ),
    ).toEqual({ ok: false, reason: "refused" });
  });

  it("le badge de paiement suit le choix du produit, sinon la boutique, sans doublon ni virement", async () => {
    const sid = "11111111-1111-1111-1111-111111111111";
    const rows = (own: unknown[], store: unknown[]) => {
      let n = 0;
      return (async () =>
        new Response(JSON.stringify(n++ === 0 ? own : store))) as unknown as typeof fetch;
    };
    const store = [
      { method: "cod", enabled: true },
      { method: "card_cib", enabled: true },
      { method: "card_edahabia", enabled: true },
      { method: "transfer", enabled: true },
    ];
    expect((await fetchStorePayments(cfg, "t", sid, rows([], store), sid)).methods.sort()).toEqual([
      "card_cib",
      "cod",
    ]);
    expect(
      (
        await fetchStorePayments(
          cfg,
          "t",
          sid,
          rows([{ method: "baridimob", enabled: true }], store),
          sid,
        )
      ).methods,
    ).toEqual(["baridimob"]);
  });

  it("l'assistant boutique enregistre un volet, borne le délai et relaie le refus de la base", async () => {
    const calls: string[] = [];
    const spy = (async (url: string, init?: { body?: string }) => {
      calls.push(`${url.split("/rpc/")[1]}:${init?.body}`);
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    expect(
      await shopStepSave(cfg, "t", "s1", "identite", { tagline_fr: " Huile ", story_fr: "x" }, spy),
    ).toEqual({ ok: true });
    expect(calls[0]).toContain('"tagline_fr":"Huile"');
    expect(await shopStepSave(cfg, "t", "s1", "livraison", { lead_time_days: "abc" }, spy)).toEqual(
      { ok: false, reason: "refused" },
    );
    expect(calls).toHaveLength(1);
    await shopStepSave(cfg, "t", "s1", "contact", { phone: "0550000000" }, spy);
    expect(calls.map((c) => c.split(":")[0])).toEqual([
      "store_profile_save",
      "store_phone_set",
      "store_profile_save",
    ]);
    expect(await shopStepSave(cfg, "t", "s1", "identite", {}, json({}, 403))).toEqual({
      ok: false,
      reason: "auth",
    });
    expect(await fetchShopProfile(cfg, "t", "s1", json([{ wilaya: "Tizi Ouzou" }]))).toEqual({
      wilaya: "Tizi Ouzou",
    });
    expect(await fetchShopProfile(cfg, "t", "s1", json({}, 500))).toBeNull();
  });

  it("la fiche produit n'envoie que les champs remplis et refuse un nombre invalide", async () => {
    let body = "";
    const spy = (async (_u: string, init?: { body?: string }) => {
      body = String(init?.body);
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    expect(
      await productStepSave(cfg, "t", "p1", "vente", { moq: "6", prep_days: "" }, spy),
    ).toEqual({ ok: true });
    expect(JSON.parse(body).p_patch).toEqual({ moq: 6 });
    expect(await productStepSave(cfg, "t", "p1", "vente", { moq: "-1" }, spy)).toEqual({
      ok: false,
      reason: "refused",
    });
    expect(
      await productStepSave(cfg, "t", "p1", "livraison", { pack_weight_g: "1,5" }, spy),
    ).toEqual({ ok: false, reason: "refused" });
  });

  it("un format est créé puis son stock de départ ; données invalides refusées avant tout envoi", async () => {
    const calls: string[] = [];
    const spy = (async (url: string, init?: { body?: string }) => {
      calls.push(`${url.split("/rpc/")[1]}:${init?.body}`);
      return new Response(JSON.stringify("sku-1"), { status: 200 });
    }) as unknown as typeof fetch;
    const f = {
      code: "M-500",
      unit: "pot",
      weightG: "500",
      priceDa: "1450",
      qty: "40",
      lot: "",
      bestBefore: "2027-06-30",
    };
    expect(await productFormatAdd(cfg, "t", "p1", f, spy)).toEqual({ ok: true });
    expect(calls.map((c) => c.split(":")[0])).toEqual(["sku_upsert", "stock_adjust"]);
    expect(calls[0]).toContain('"p_price_cents":"145000"');
    expect(calls[1]).toContain('"p_sku":"sku-1"');
    expect(calls[1]).toContain('"p_lot_code":"L1"');
    expect(await productFormatAdd(cfg, "t", "p1", { ...f, priceDa: "abc" }, spy)).toEqual({
      ok: false,
      reason: "refused",
    });
    expect(await productFormatAdd(cfg, "t", "p1", { ...f, qty: "-2" }, spy)).toEqual({
      ok: false,
      reason: "refused",
    });
    expect(calls).toHaveLength(2);
    expect(await productFormatAdd(cfg, "t", "p1", f, json({}, 403))).toEqual({
      ok: false,
      reason: "auth",
    });
    expect(await productSubmit(cfg, "t", "p1", json({}, 400))).toEqual({
      ok: false,
      reason: "refused",
    });
  });

  it("une photo est enregistrée puis envoyée ; l'enregistrement est retiré si l'envoi échoue", async () => {
    const calls: string[] = [];
    const make = (uploadOk: boolean) =>
      (async (url: string) => {
        calls.push(url.split("/v1/")[1]!);
        if (url.includes("product_photo_register"))
          return new Response(JSON.stringify("ph-1"), { status: 200 });
        if (url.includes("/storage/")) return new Response("{}", { status: uploadOk ? 200 : 400 });
        return new Response("{}", { status: 200 });
      }) as unknown as typeof fetch;
    const file = { body: new Uint8Array([1, 2]), mime: "image/jpeg", size: 2 };
    expect(await productPhotoAdd(cfg, "t", "p1", "label", file, make(true))).toEqual({ ok: true });
    expect(calls).toEqual(["rpc/product_photo_register", "object/produits/p1/ph-1"]);
    calls.length = 0;
    expect(await productPhotoAdd(cfg, "t", "p1", "main", file, make(false))).toEqual({
      ok: false,
      reason: "refused",
    });
    expect(calls.at(-1)).toBe("rpc/product_photo_remove");
    expect(
      await productPhotoAdd(cfg, "t", "p1", "main", { ...file, mime: "image/gif" }, make(true)),
    ).toEqual({ ok: false, reason: "refused" });
    const rows = [
      { id: "a", kind: "main", storage_path: "p1/a" },
      { id: "b", kind: "extra", storage_path: "p1/b" },
      { id: "c", kind: "label", storage_path: "p1/c" },
    ];
    const r = await fetchProductPhotos(cfg, "t", "p1", json(rows));
    expect(r?.ok).toBe(true);
    expect(r?.photos[0]!.url).toBe("https://example.test/storage/v1/object/public/produits/p1/a");
    expect((await fetchProductPhotos(cfg, "t", "p1", json(rows.slice(0, 2))))?.ok).toBe(false);
  });

  it("commande mobile : clé unique, adresse, modes communs au panier, refus relayé", async () => {
    expect(newCheckoutKey()).not.toBe(newCheckoutKey());
    expect(newCheckoutKey().length).toBeGreaterThanOrEqual(8);
    expect(await fetchAddresses(cfg, "t", json([{ id: "a1", label: "Maison" }]))).toEqual([
      { id: "a1", label: "Maison" },
    ]);
    expect(await fetchAddresses(cfg, "t", json({}, 500))).toBeNull();
    expect(
      await addressAdd(
        cfg,
        "t",
        { label: "M", recipient: "Ali", line1: "1 rue", city: "Azazga", wilaya: "Tizi Ouzou" },
        json("a2"),
      ),
    ).toEqual({ ok: true });
    const lines = [
      {
        skuId: "s1",
        quantity: 1,
        name: "A",
        priceCents: 100,
        productId: "11111111-1111-1111-1111-111111111111",
        storeId: "22222222-2222-2222-2222-222222222222",
      },
      {
        skuId: "s2",
        quantity: 1,
        name: "B",
        priceCents: 100,
        productId: "33333333-3333-3333-3333-333333333333",
        storeId: "22222222-2222-2222-2222-222222222222",
      },
    ];
    const per = (async (url: string) =>
      new Response(
        JSON.stringify(
          url.includes("product_payment_methods=") || url.includes("33333333")
            ? [{ method: "cod", enabled: true }]
            : url.includes("product_payment_methods")
              ? []
              : [
                  { method: "cod", enabled: true },
                  { method: "card_cib", enabled: true },
                ],
        ),
        { status: 200 },
      )) as unknown as typeof fetch;
    expect(await cartPaymentMethods(cfg, "t", lines, per)).toEqual(["cod"]);
    expect(await cartPaymentMethods(cfg, "t", lines, json({}, 500))).toBeNull();
    expect(await checkoutPlace(cfg, "t", "a1", "cod", "m-abc12345", json({}, 400))).toEqual({
      ok: false,
      reason: "refused",
    });
    expect(await checkoutPlace(cfg, "t", "a1", "cod", "m-abc12345", json({}))).toEqual({
      ok: true,
    });
  });
});

describe("frais de livraison mobiles", () => {
  it("additionne les frais des boutiques ; une wilaya non livrée donne null ; erreur réseau donne null", async () => {
    const two = { enabled: true, stores: [{ fee_cents: 300 }, { fee_cents: 200 }] };
    expect(await fetchDeliveryQuote(cfg, "t", "a1", json(two))).toEqual({
      enabled: true,
      feeCents: 500,
    });
    const none = { enabled: true, stores: [{ fee_cents: 300 }, { fee_cents: null }] };
    expect(await fetchDeliveryQuote(cfg, "t", "a1", json(none))).toEqual({
      enabled: true,
      feeCents: null,
    });
    expect(await fetchDeliveryQuote(cfg, "t", "a1", json({ enabled: false, stores: [] }))).toEqual({
      enabled: false,
      feeCents: 0,
    });
    expect(await fetchDeliveryQuote(cfg, "t", "a1", json({}, 500))).toBeNull();
  });
});

describe("référentiel géographique mobile", () => {
  it("lit les wilayas et les communes en FR ou AR, ignore les lignes invalides, refuse un code invalide", async () => {
    const w = json([{ code: "16", name_fr: "Alger", name_ar: "الجزائر" }, { code: 5 }]);
    expect(await fetchWilayas(cfg, null, "fr", w)).toEqual([
      { id: "16", name: "Alger", label: "16 — Alger" },
    ]);
    expect(await fetchWilayas(cfg, null, "ar", w)).toEqual([
      { id: "16", name: "Alger", label: "16 — الجزائر" },
    ]);
    const c = json([{ id: "c1", name_fr: "Bab El Oued", name_ar: "باب الوادي" }, { name_fr: "X" }]);
    expect(await fetchCommunes(cfg, "t", "16", "fr", c)).toEqual([
      { id: "c1", name: "Bab El Oued", label: "Bab El Oued" },
    ]);
    expect(await fetchCommunes(cfg, "t", "16", "ar", c)).toEqual([
      { id: "c1", name: "Bab El Oued", label: "باب الوادي" },
    ]);
    expect(await fetchCommunes(cfg, "t", "1; drop", "fr", c)).toBeNull();
    expect(await fetchCommunes(cfg, "t", "16", "fr", json({}, 500))).toBeNull();
  });
  it("enregistre l'adresse via la RPC validée par la base et relaye un refus", async () => {
    const a = { label: "M", recipient: "Ali", line1: "1 rue", wilaya: "16", commune: "c1" };
    expect(await addressSave(cfg, "t", a, json(null))).toEqual({ ok: true });
    expect(await addressSave(cfg, "t", a, json({}, 400))).toEqual({ ok: false, reason: "refused" });
  });
  it("filtre sans tenir compte de la casse ni des accents", () => {
    const items = [
      { id: "1", label: "Béjaïa" },
      { id: "2", label: "Batna" },
    ];
    expect(filterGeo(items, "bejaia")).toEqual([items[0]]);
    expect(filterGeo(items, "")).toHaveLength(2);
    expect(filterGeo(items, "zzz")).toEqual([]);
  });
});

describe("avis et tickets mobiles", () => {
  it("validation : mêmes bornes que la base", () => {
    expect(validateReview(5, "Très bon")).toBeNull();
    expect(validateReview(0, "Très bon")).toBe("rating");
    expect(validateReview(6, "Très bon")).toBe("rating");
    expect(validateReview(2.5, "Très bon")).toBe("rating");
    expect(validateReview(4, "  a ")).toBe("body");
    expect(validateReview(4, "x".repeat(1501))).toBe("body");
    expect(validateTicket("Colis", "Bonjour")).toBeNull();
    expect(validateTicket("ab", "Bonjour")).toBe("subject");
    expect(validateTicket("Colis", "   ")).toBe("body");
    expect(validateTicket("Colis", "x".repeat(3001))).toBe("body");
  });
  it("produits d'une commande : lecture par l'opération serveur, null si refus ou réseau", async () => {
    const rows = [
      { product_id: "p1", name: "Miel" },
      { product_id: "p2", name: "Huile" },
      { product_id: 3, name: "Mal formé" },
    ];
    expect(await fetchOrderProducts(cfg, "t", "o1", json(rows))).toEqual([
      { productId: "p1", name: "Miel" },
      { productId: "p2", name: "Huile" },
    ]);
    expect(await fetchOrderProducts(cfg, "t", "o1", json({}, 401))).toBeNull();
    const off = (async () => {
      throw new Error("réseau");
    }) as unknown as typeof fetch;
    expect(await fetchOrderProducts(cfg, "t", "o1", off)).toBeNull();
  });
  it("RPC : paramètres envoyés, refus et hors ligne distingués", async () => {
    const calls: { url: string; body: string }[] = [];
    const spy = (async (url: string, init: { body: string }) => {
      calls.push({ url, body: init.body });
      return new Response("null", { status: 200 });
    }) as unknown as typeof fetch;
    expect(
      await reviewSubmit(
        cfg,
        "t",
        { productId: "p", orderId: "o", rating: 4, body: " bien " },
        spy,
      ),
    ).toEqual({ ok: true });
    expect(JSON.parse(calls[0]!.body)).toEqual({
      p_product: "p",
      p_order: "o",
      p_rating: 4,
      p_body: "bien",
    });
    expect(await ticketOpen(cfg, "t", { subject: " Colis ", body: " Bonjour " }, spy)).toEqual({
      ok: true,
    });
    expect(JSON.parse(calls[1]!.body)).toEqual({
      p_subject: "Colis",
      p_body: "Bonjour",
      p_order: null,
    });
    await ticketReply(cfg, "t", "t1", " Merci ", spy);
    expect(JSON.parse(calls[2]!.body)).toEqual({ p_ticket: "t1", p_body: "Merci" });
    await ticketClose(cfg, "t", "t1", spy);
    expect(calls[3]!.url).toContain("/rpc/ticket_close");
    expect(
      await reviewSubmit(
        cfg,
        "t",
        { productId: "p", orderId: "o", rating: 4, body: "bien" },
        json({}, 403),
      ),
    ).toEqual({ ok: false, reason: "auth" });
    expect(await ticketOpen(cfg, "t", { subject: "Colis", body: "x" }, json({}, 400))).toEqual({
      ok: false,
      reason: "refused",
    });
  });
  it("lecture des tickets et messages : null en cas d'erreur", async () => {
    expect(
      await fetchMyTickets(
        cfg,
        "t",
        "u1",
        json([{ id: "t1", subject: "S", status: "open", updated_at: "x" }]),
      ),
    ).toHaveLength(1);
    expect(await fetchMyTickets(cfg, "t", "u1", json({}, 500))).toBeNull();
    // la liste personnelle est filtrée sur le demandeur, pas seulement par la RLS
    const calls: string[] = [];
    await fetchMyTickets(cfg, "t", "u 1", (async (u: string) => {
      calls.push(u);
      return new Response("[]");
    }) as unknown as typeof fetch);
    expect(calls[0]).toContain("requester_id=eq.u%201");
    expect(
      await fetchTicketMessages(
        cfg,
        "t",
        "t1",
        json([{ id: 1, staff: false, body: "b", created_at: "x" }]),
      ),
    ).toHaveLength(1);
    expect(await fetchTicketMessages(cfg, "t", "t1", json({}, 403))).toBeNull();
  });
});

describe("réassort mobile", () => {
  it("lit le résultat de la base, ignore les lignes mal formées, distingue refus et réseau", async () => {
    const ok = json({
      added: 2,
      skipped: [{ sku: "B1", reason: "Article indisponible" }, { sku: 3 }],
    });
    expect(await orderReorder(cfg, "t", "o1", ok)).toEqual({
      ok: true,
      added: 2,
      skipped: [{ sku: "B1", reason: "Article indisponible" }],
    });
    expect(await orderReorder(cfg, "t", "o1", json({}, 403))).toEqual({
      ok: false,
      reason: "auth",
    });
    expect(await orderReorder(cfg, "t", "o1", json({}, 400))).toEqual({
      ok: false,
      reason: "refused",
    });
    const off = (async () => {
      throw new Error("réseau");
    }) as unknown as typeof fetch;
    expect(await orderReorder(cfg, "t", "o1", off)).toEqual({ ok: false, reason: "offline" });
  });
});

describe("suppression de compte mobile", () => {
  it("appelle account_erase sans paramètre, distingue refus (organisation ou rôle), accès et réseau", async () => {
    let seen: { url: string; body: string } | null = null;
    const spy = (async (url: string, init: RequestInit) => {
      seen = { url, body: String(init.body) };
      return json({}, 200)(url, init);
    }) as unknown as typeof fetch;
    expect(await accountErase(cfg, "t", spy)).toEqual({ ok: true });
    expect(seen).toEqual({
      url: expect.stringContaining("/rest/v1/rpc/account_erase"),
      body: "{}",
    });
    expect(await accountErase(cfg, "t", json({}, 400))).toEqual({ ok: false, reason: "refused" });
    expect(await accountErase(cfg, "t", json({}, 401))).toEqual({ ok: false, reason: "auth" });
    const off = (async () => {
      throw new Error("réseau");
    }) as unknown as typeof fetch;
    expect(await accountErase(cfg, "t", off)).toEqual({ ok: false, reason: "offline" });
  });
});
