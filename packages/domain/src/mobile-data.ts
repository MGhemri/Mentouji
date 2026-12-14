import { parseDinarToCentimes } from "./money";
/**
 * Données des écrans mobiles (accueil public, Business, tableau de bord Pro) : lecture via la clé publique et le jeton de
 * l'utilisateur ; les droits sont ceux de la RLS. Aucune règle métier ici. Les jeux « démo » ne servent que lorsque
 * l'application n'a pas de serveur configuré : ils sont fictifs et toujours signalés comme tels à l'écran.
 */
type Cfg = { url: string; anonKey: string };
const base = (url: string) => url.replace(/\/$/, "");
const headers = (cfg: Cfg, token?: string) => ({
  apikey: cfg.anonKey,
  accept: "application/json",
  ...(token ? { authorization: `Bearer ${token}` } : {}),
});

export type ProductSummary = {
  id: string;
  name_fr: string;
  name_ar: string | null;
  origin: string | null;
  skuId: string | null;
  priceCents: number | null;
  unit: string | null;
  storeId?: string | null;
  perishable?: boolean;
};
export type ProductsResult =
  { state: "ready"; items: ProductSummary[] } | { state: "empty" | "error" | "offline"; items: [] };

const clean = (s: string) =>
  s
    .replace(/[\\%_,()*]/g, " ")
    .trim()
    .slice(0, 60);

/** Produits visibles (RLS : actifs seulement pour un anonyme) avec leur premier SKU et son prix. */
export const fetchProducts = async (
  cfg: Cfg,
  opts: {
    query?: string;
    origin?: string;
    token?: string;
    limit?: number;
    storeIds?: string[];
  } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<ProductsResult> => {
  const params = new URLSearchParams({
    select: "id,name_fr,name_ar,origin,store_id,perishable,skus(id,price_cents,unit)",
    order: "name_fr.asc",
    limit: String(opts.limit ?? 20),
  });
  const q = opts.query ? clean(opts.query) : "";
  if (q) params.set("or", `(name_fr.ilike.*${q}*,name_ar.ilike.*${q}*)`);
  const origin = opts.origin ? clean(opts.origin) : "";
  if (origin) params.set("origin", `ilike.*${origin}*`);
  if (opts.storeIds)
    params.set(
      "store_id",
      `in.(${opts.storeIds.filter((i) => /^[0-9a-f-]{36}$/.test(i)).join(",")})`,
    );
  let res: Response;
  try {
    res = await fetchImpl(`${base(cfg.url)}/rest/v1/products?${params}`, {
      headers: headers(cfg, opts.token),
    });
  } catch {
    return { state: "offline", items: [] };
  }
  if (!res.ok) return { state: "error", items: [] };
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { state: "error", items: [] };
  }
  if (!Array.isArray(body)) return { state: "error", items: [] };
  const items: ProductSummary[] = [];
  for (const r of body as Row[]) {
    if (typeof r.id !== "string" || typeof r.name_fr !== "string") continue;
    const skus = Array.isArray(r.skus) ? (r.skus as Row[]) : [];
    const sku = skus.find((s) => typeof s.id === "string");
    items.push({
      id: r.id,
      name_fr: r.name_fr,
      name_ar: typeof r.name_ar === "string" ? r.name_ar : null,
      origin: typeof r.origin === "string" ? r.origin : null,
      skuId: sku ? (sku.id as string) : null,
      priceCents: sku && sku.price_cents != null ? Number(sku.price_cents) : null,
      unit: sku && typeof sku.unit === "string" ? sku.unit : null,
      storeId: typeof r.store_id === "string" ? r.store_id : null,
      perishable: r.perishable === true,
    });
  }
  return items.length === 0 ? { state: "empty", items: [] } : { state: "ready", items };
};

export type CartResult = { ok: true } | { ok: false; reason: "auth" | "refused" | "offline" };

/** Ajoute un SKU au panier (RPC cart_set_item : la base applique audience, stock et mono-boutique). */
export const cartSetItem = async (
  cfg: Cfg,
  token: string,
  skuId: string,
  quantity: number,
  fetchImpl: typeof fetch = fetch,
): Promise<CartResult> => {
  let res: Response;
  try {
    res = await fetchImpl(`${base(cfg.url)}/rest/v1/rpc/cart_set_item`, {
      method: "POST",
      headers: { ...headers(cfg, token), "content-type": "application/json" },
      body: JSON.stringify({ p_sku: skuId, p_quantity: quantity }),
    });
  } catch {
    return { ok: false, reason: "offline" };
  }
  if (res.ok) return { ok: true };
  return { ok: false, reason: res.status === 401 || res.status === 403 ? "auth" : "refused" };
};

export type CartLine = {
  skuId: string;
  quantity: number;
  name: string;
  priceCents: number;
  productId: string;
  storeId: string;
};
export type CartLinesResult =
  | { state: "ready"; items: CartLine[] }
  | { state: "empty" | "error" | "offline" | "forbidden"; items: [] };

type Row = Record<string, unknown> & {
  skus?: {
    price_cents?: number;
    products?: { id?: string; store_id?: string; name_fr?: string; perishable?: boolean };
  };
};

export const fetchCart = async (
  cfg: Cfg,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<CartLinesResult> => {
  let res: Response;
  try {
    res = await fetchImpl(
      `${base(cfg.url)}/rest/v1/cart_items?select=sku_id,quantity,skus(price_cents,products(id,store_id,name_fr))`,
      { headers: headers(cfg, token) },
    );
  } catch {
    return { state: "offline", items: [] };
  }
  if (res.status === 401 || res.status === 403) return { state: "forbidden", items: [] };
  if (!res.ok) return { state: "error", items: [] };
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { state: "error", items: [] };
  }
  if (!Array.isArray(body)) return { state: "error", items: [] };
  const items = (body as Row[]).map((r) => ({
    skuId: String(r.sku_id),
    quantity: Number(r.quantity),
    name: String(r.skus?.products?.name_fr ?? ""),
    priceCents: Number(r.skus?.price_cents ?? 0),
    productId: String(r.skus?.products?.id ?? ""),
    storeId: String(r.skus?.products?.store_id ?? ""),
  }));
  return items.length === 0 ? { state: "empty", items: [] } : { state: "ready", items };
};

/** Seuil d'alerte de stock affiché au vendeur (aide visuelle, pas une règle commerciale). */
export const LOW_STOCK_THRESHOLD = 5;
export const TO_PREPARE_STATUSES = ["paid_simulated", "preparing"] as const;

export type ProDashboard = {
  ordersTotal: number;
  deliveredCents: number;
  toPrepare: { id: string; totalCents: number; createdAt: string; status: string }[];
  lowStock: { skuId: string; name: string; quantity: number; perishable: boolean }[];
  /** Commandes en attente de paiement/preuve (délai de preuve géré par le serveur). */
  awaitingPayment: number;
  /** Commandes refusées à la livraison (paiement à la livraison). */
  refused: number;
  /** Dernière facture Mentouji émise à la boutique, si le compte peut la lire. */
  invoice: { number: string; totalCents: number; status: string; dueAt: string } | null;
};
export type ProDashboardResult =
  { state: "ready"; data: ProDashboard } | { state: "error" | "offline" | "forbidden"; data: null };

/** Tableau de bord du vendeur : commandes de SES boutiques et stocks bas (la RLS borne tout au périmètre du compte). */
export const fetchProDashboard = async (
  cfg: Cfg,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ProDashboardResult> => {
  const get = async (path: string, extra: Record<string, string> = {}) => {
    const res = await fetchImpl(`${base(cfg.url)}/rest/v1/${path}`, {
      headers: { ...headers(cfg, token), ...extra },
    });
    return res;
  };
  try {
    const [orders, lots] = await Promise.all([
      get("orders?select=id,status,total_cents,created_at&order=created_at.desc&limit=200"),
      get("stock_lots?select=sku_id,quantity_on_hand,skus(products(name_fr,perishable))&limit=500"),
    ]);
    if ([orders, lots].some((r) => r.status === 401 || r.status === 403))
      return { state: "forbidden", data: null };
    if (!orders.ok || !lots.ok) return { state: "error", data: null };
    const inv = await fetchMyInvoices(cfg, token, fetchImpl);
    const first = inv.items[0];
    const lastInvoice = first
      ? {
          number: first.number,
          totalCents: Number(first.total_cents),
          status: first.status,
          dueAt: first.due_at,
        }
      : null;
    const o = (await orders.json()) as Row[];
    const l = (await lots.json()) as Row[];
    const bySku = new Map<string, { name: string; quantity: number; perishable: boolean }>();
    for (const row of l) {
      const id = String(row.sku_id);
      const cur = bySku.get(id) ?? {
        name: String(row.skus?.products?.name_fr ?? ""),
        quantity: 0,
        perishable: row.skus?.products?.perishable === true,
      };
      cur.quantity += Number(row.quantity_on_hand);
      bySku.set(id, cur);
    }
    return {
      state: "ready",
      data: {
        ordersTotal: o.length,
        deliveredCents: o
          .filter((r) => r.status === "delivered")
          .reduce((sum, r) => sum + Number(r.total_cents), 0),
        toPrepare: o
          .filter((r) => (TO_PREPARE_STATUSES as readonly string[]).includes(String(r.status)))
          .map((r) => ({
            id: String(r.id),
            totalCents: Number(r.total_cents),
            createdAt: String(r.created_at),
            status: String(r.status),
          })),
        lowStock: [...bySku.entries()]
          .filter(([, v]) => v.quantity <= LOW_STOCK_THRESHOLD)
          .map(([skuId, v]) => ({
            skuId,
            name: v.name,
            quantity: v.quantity,
            perishable: v.perishable,
          })),
        awaitingPayment: o.filter((r) => r.status === "awaiting_payment").length,
        refused: o.filter((r) => r.status === "refused").length,
        invoice: lastInvoice,
      },
    };
  } catch {
    return { state: "offline", data: null };
  }
};

/** Wilayas proposées à la découverte : liste géographique, sans donnée commerciale ; le filtre porte sur l'origine déclarée du produit. */
export const WILAYAS = [
  { code: "15", name: "Tizi Ouzou", nameAr: "تيزي وزو", region: "Kabylie", regionAr: "القبائل" },
  { code: "07", name: "Biskra", nameAr: "بسكرة", region: "Biskra", regionAr: "بسكرة" },
  { code: "17", name: "Djelfa", nameAr: "الجلفة", region: "Djelfa", regionAr: "الجلفة" },
  { code: "06", name: "Béjaïa", nameAr: "بجاية", region: "Béjaïa", regionAr: "بجاية" },
  { code: "05", name: "Batna", nameAr: "باتنة", region: "Batna", regionAr: "باتنة" },
] as const;

/** Jeux fictifs de démonstration (aucun serveur configuré). Toujours accompagnés de la bannière « données fictives ». */
export const DEMO_PRODUCTS: ProductSummary[] = [
  {
    id: "demo-1",
    name_fr: "Huile d'olive vierge extra",
    name_ar: "زيت زيتون بكر ممتاز",
    origin: "Kabylie",
    skuId: null,
    priceCents: 145000,
    unit: "1 L",
  },
  {
    id: "demo-2",
    name_fr: "Miel de montagne",
    name_ar: "عسل الجبال",
    origin: "Bouira",
    skuId: null,
    priceCents: 198000,
    unit: "500 g",
  },
  {
    id: "demo-3",
    name_fr: "Dattes Deglet Nour",
    name_ar: "دقلة نور",
    origin: "Biskra",
    skuId: null,
    priceCents: 98000,
    unit: "1 kg",
  },
  {
    id: "demo-4",
    name_fr: "Pot en céramique kabyle",
    name_ar: "إناء فخاري قبائلي",
    origin: "Kabylie",
    skuId: null,
    priceCents: 320000,
    unit: "pièce",
  },
];
export const DEMO_PRO: ProDashboard = {
  ordersTotal: 42,
  deliveredCents: 8475000,
  toPrepare: [
    {
      id: "MTJ-000582",
      totalCents: 497000,
      createdAt: "2026-01-15T10:14:00Z",
      status: "paid_simulated",
    },
    {
      id: "MTJ-000581",
      totalCents: 198000,
      createdAt: "2026-01-15T09:02:00Z",
      status: "paid_simulated",
    },
  ],
  lowStock: [{ skuId: "demo-s1", name: "Miel de montagne", quantity: 3, perishable: false }],
  awaitingPayment: 2,
  refused: 1,
  invoice: {
    number: "FACT-DEMO",
    totalCents: 678000,
    status: "issued",
    dueAt: "2026-02-15T00:00:00Z",
  },
};

export type StoreSummary = { id: string; name: string };
/** Boutiques publiques (actives, organisation validée : RLS) : « producteurs partenaires » de l'accueil Business. */
export const fetchStores = async (
  cfg: Cfg,
  fetchImpl: typeof fetch = fetch,
  limit = 6,
): Promise<{ state: "ready" | "empty" | "error" | "offline"; items: StoreSummary[] }> => {
  try {
    const res = await fetchImpl(
      `${base(cfg.url)}/rest/v1/stores?select=id,name&order=name.asc&limit=${limit}`,
      {
        headers: headers(cfg),
      },
    );
    if (!res.ok) return { state: "error", items: [] };
    const body = (await res.json()) as unknown;
    const items = Array.isArray(body)
      ? (body as Row[])
          .filter((r) => typeof r.id === "string" && typeof r.name === "string")
          .map((r) => ({ id: r.id as string, name: r.name as string }))
      : [];
    return { state: items.length ? "ready" : "empty", items };
  } catch {
    return { state: "offline", items: [] };
  }
};

export const DEMO_STORES: StoreSummary[] = [
  { id: "demo-s1", name: "Coopérative Olea Kabylie" },
  { id: "demo-s2", name: "Terroirs du Chélif" },
];

/** Rôles du compte (RLS : les siens) : sert uniquement à afficher le sélecteur d'espace ; le serveur reste la barrière. */
export const fetchMyRoles = async (
  cfg: Cfg,
  token: string,
  userId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> => {
  try {
    const res = await fetchImpl(
      `${base(cfg.url)}/rest/v1/role_assignments?select=role&revoked_at=is.null&user_id=eq.${encodeURIComponent(userId)}`,
      { headers: headers(cfg, token) },
    );
    if (!res.ok) return [];
    const body = (await res.json()) as unknown;
    return Array.isArray(body) ? (body as { role?: unknown }[]).map((r) => String(r.role)) : [];
  } catch {
    return [];
  }
};

export type MyStore = { id: string; name: string };
/** Boutiques de mon organisation vendeur (rôle SELLER d'organisation) : sert à cadrer « mes produits » et le nom affiché. */
export const fetchMyStores = async (
  cfg: Cfg,
  token: string,
  userId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<MyStore[]> => {
  try {
    const r1 = await fetchImpl(
      `${base(cfg.url)}/rest/v1/role_assignments?select=scope_id&role=eq.SELLER&scope_type=eq.organization&revoked_at=is.null&user_id=eq.${encodeURIComponent(userId)}`,
      { headers: headers(cfg, token) },
    );
    if (!r1.ok) return [];
    const orgs = ((await r1.json()) as { scope_id?: unknown }[])
      .map((r) => String(r.scope_id))
      .filter((i) => /^[0-9a-f-]{36}$/.test(i));
    if (orgs.length === 0) return [];
    const r2 = await fetchImpl(
      `${base(cfg.url)}/rest/v1/stores?select=id,name&organization_id=in.(${orgs.join(",")})`,
      { headers: headers(cfg, token) },
    );
    if (!r2.ok) return [];
    return ((await r2.json()) as MyStore[]).filter((s) => typeof s.id === "string");
  } catch {
    return [];
  }
};

export type InvoiceRow = {
  id: string;
  number: string;
  total_cents: number | string;
  status: string;
  due_at: string;
};
export const fetchMyInvoices = async (
  cfg: Cfg,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{
  state: "ready" | "empty" | "error" | "offline" | "forbidden";
  items: InvoiceRow[];
}> => {
  try {
    const res = await fetchImpl(
      `${base(cfg.url)}/rest/v1/seller_invoices?select=id,number,total_cents,status,due_at&order=period.desc&limit=24`,
      { headers: headers(cfg, token) },
    );
    if (res.status === 401 || res.status === 403) return { state: "forbidden", items: [] };
    if (!res.ok) return { state: "error", items: [] };
    const items = (await res.json()) as InvoiceRow[];
    return { state: items.length ? "ready" : "empty", items };
  } catch {
    return { state: "offline", items: [] };
  }
};

export type StorePayments =
  { state: "ready"; methods: string[] } | { state: "error" | "offline" | "auth"; methods: [] };

/** Modes de paiement proposés pour un produit : son choix propre s'il en a un, sinon ceux de la boutique (lecture réservée aux comptes connectés). */
export const fetchStorePayments = async (
  cfg: Cfg,
  token: string,
  storeId: string,
  fetchImpl: typeof fetch = fetch,
  productId?: string,
): Promise<StorePayments> => {
  if (!/^[0-9a-f-]{36}$/.test(storeId)) return { state: "error", methods: [] };
  const get = async (path: string) => {
    const res = await fetchImpl(`${base(cfg.url)}/rest/v1/${path}`, {
      headers: headers(cfg, token),
    });
    if (res.status === 401 || res.status === 403) return "auth" as const;
    if (!res.ok) return "error" as const;
    return (await res.json()) as { method: string; enabled: boolean }[];
  };
  try {
    if (productId && /^[0-9a-f-]{36}$/.test(productId)) {
      const own = await get(
        `product_payment_methods?select=method,enabled&product_id=eq.${productId}`,
      );
      if (own === "auth") return { state: "auth", methods: [] };
      if (own !== "error" && own.length > 0) return { state: "ready", methods: payMethods(own) };
    }
    const rows = await get(`store_payment_methods?select=method,enabled&store_id=eq.${storeId}`);
    if (rows === "auth") return { state: "auth", methods: [] };
    if (rows === "error") return { state: "error", methods: [] };
    return { state: "ready", methods: payMethods(rows) };
  } catch {
    return { state: "offline", methods: [] };
  }
};

/** Modes affichés à l'acheteur : actifs seulement, carte CIB/Edahabia en une seule entrée (« card_cib »), jamais le virement. */
const payMethods = (rows: { method: string; enabled: boolean }[]): string[] => [
  ...new Set(
    rows
      .filter((r) => r.enabled && r.method !== "transfer")
      .map((r) => (r.method === "card_edahabia" ? "card_cib" : r.method)),
  ),
];

export const ORDER_NEXT: Record<string, "preparing" | "shipped" | "delivered"> = {
  paid_simulated: "preparing",
  preparing: "shipped",
  shipped: "delivered",
};

type RpcResult = { ok: true } | { ok: false; reason: "auth" | "refused" | "offline" };
const rpc = async (
  cfg: Cfg,
  token: string,
  fn: string,
  body: Record<string, unknown>,
  fetchImpl: typeof fetch,
): Promise<RpcResult> => {
  try {
    const res = await fetchImpl(`${base(cfg.url)}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { ...headers(cfg, token), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return { ok: true };
    return { ok: false, reason: res.status === 401 || res.status === 403 ? "auth" : "refused" };
  } catch {
    return { ok: false, reason: "offline" };
  }
};

/** Fait avancer une commande (RPC order_set_status : droit store.manage et transitions vérifiés par la base). */
export const orderAdvance = (
  cfg: Cfg,
  token: string,
  orderId: string,
  to: "preparing" | "shipped" | "delivered",
  fetchImpl: typeof fetch = fetch,
) =>
  rpc(
    cfg,
    token,
    "order_set_status",
    { p_order: orderId, p_to: to, p_reason: "mise à jour par le vendeur (mobile)" },
    fetchImpl,
  );

/** Refus à la livraison (paiement à la livraison) : motif obligatoire, règles appliquées par la base. */
export const orderRefuseDelivery = (
  cfg: Cfg,
  token: string,
  orderId: string,
  reason: string,
  fetchImpl: typeof fetch = fetch,
): Promise<RpcResult> =>
  reason.trim().length === 0
    ? Promise.resolve({ ok: false, reason: "refused" })
    : rpc(
        cfg,
        token,
        "order_refuse_delivery",
        { p_order: orderId, p_reason: reason.trim() },
        fetchImpl,
      );

/** Annulation d'une commande (RPC order_cancel : statuts annulables et droits vérifiés par la base). */
export const orderCancel = (
  cfg: Cfg,
  token: string,
  orderId: string,
  reason: string,
  fetchImpl: typeof fetch = fetch,
) =>
  rpc(
    cfg,
    token,
    "order_cancel",
    { p_order: orderId, p_reason: reason.trim() || "annulation depuis le mobile" },
    fetchImpl,
  );

export type PayChoices = { cod: boolean; card: boolean; baridimob: boolean };
/** Trois choix de paiement du producteur : livraison, carte CIB/Edahabia (une case), BaridiMob. Le virement n'existe plus. */
export const choicesFromRows = (rows: { method: string; enabled: boolean }[]): PayChoices => {
  const on = (m: string) => rows.some((r) => r.method === m && r.enabled);
  return {
    cod: on("cod"),
    card: on("card_cib") && on("card_edahabia"),
    baridimob: on("baridimob"),
  };
};

export type PaymentSettings = {
  state: "ready" | "error" | "offline" | "forbidden";
  store: Record<string, PayChoices>;
  /** Produits ayant un choix propre ; les autres suivent leur boutique. */
  product: Record<string, PayChoices>;
};

export const fetchPaymentSettings = async (
  cfg: Cfg,
  token: string,
  storeIds: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<PaymentSettings> => {
  const ids = storeIds.filter((i) => /^[0-9a-f-]{36}$/.test(i));
  const empty = { store: {}, product: {} };
  if (ids.length === 0) return { state: "ready", ...empty };
  try {
    const [st, pr] = await Promise.all([
      fetchImpl(
        `${base(cfg.url)}/rest/v1/store_payment_methods?select=store_id,method,enabled&store_id=in.(${ids.join(",")})`,
        { headers: headers(cfg, token) },
      ),
      fetchImpl(
        `${base(cfg.url)}/rest/v1/product_payment_methods?select=product_id,method,enabled,products!inner(store_id)&products.store_id=in.(${ids.join(",")})`,
        { headers: headers(cfg, token) },
      ),
    ]);
    if ([st, pr].some((r) => r.status === 401 || r.status === 403))
      return { state: "forbidden", ...empty };
    if (!st.ok || !pr.ok) return { state: "error", ...empty };
    const group = (rows: Record<string, unknown>[], key: string) => {
      const by: Record<string, { method: string; enabled: boolean }[]> = {};
      for (const r of rows) {
        const k = String(r[key]);
        (by[k] ??= []).push({ method: String(r.method), enabled: r.enabled === true });
      }
      return Object.fromEntries(Object.entries(by).map(([k, v]) => [k, choicesFromRows(v)]));
    };
    return {
      state: "ready",
      store: group((await st.json()) as Record<string, unknown>[], "store_id"),
      product: group((await pr.json()) as Record<string, unknown>[], "product_id"),
    };
  } catch {
    return { state: "offline", ...empty };
  }
};

export const storePaymentChoicesSet = (
  cfg: Cfg,
  token: string,
  storeId: string,
  c: PayChoices,
  fetchImpl: typeof fetch = fetch,
) =>
  rpc(
    cfg,
    token,
    "store_payment_choices_set",
    { p_store: storeId, p_cod: c.cod, p_card: c.card, p_baridimob: c.baridimob },
    fetchImpl,
  );

/** `useStore` = revenir aux modes de la boutique (supprime le choix propre du produit). */
export const productPaymentChoicesSet = (
  cfg: Cfg,
  token: string,
  productId: string,
  useStore: boolean,
  c: PayChoices,
  fetchImpl: typeof fetch = fetch,
) =>
  rpc(
    cfg,
    token,
    "product_payment_choices_set",
    {
      p_product: productId,
      p_use_store: useStore,
      p_cod: c.cod,
      p_card: c.card,
      p_baridimob: c.baridimob,
    },
    fetchImpl,
  );

/** Boutique virtuelle (assistant en volets) : champs par volet, mêmes clés que `store_profile_save` côté base. */
export const SHOP_STEPS = [
  { id: "identite", fields: ["tagline_fr", "tagline_ar", "story_fr", "story_ar"] },
  { id: "origine", fields: ["wilaya", "commune", "place", "know_how_fr", "know_how_ar"] },
  { id: "contact", fields: ["phone"] },
  { id: "livraison", fields: ["lead_time_days"] },
] as const;
export type ShopStepId = (typeof SHOP_STEPS)[number]["id"];
export type ShopProfile = Partial<Record<string, string | number | boolean | string[] | null>> & {
  steps_done?: string[];
};

export const fetchShopProfile = async (
  cfg: Cfg,
  token: string,
  storeId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ShopProfile | null> => {
  try {
    const res = await fetchImpl(
      `${base(cfg.url)}/rest/v1/store_profiles?store_id=eq.${encodeURIComponent(storeId)}&select=*`,
      { headers: headers(cfg, token) },
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as ShopProfile[];
    return rows[0] ?? {};
  } catch {
    return null;
  }
};

/** Enregistre un volet : le téléphone (privé) passe par sa propre fonction, le reste par `store_profile_save`. */
export const shopStepSave = async (
  cfg: Cfg,
  token: string,
  storeId: string,
  step: ShopStepId,
  values: Record<string, string>,
  fetchImpl: typeof fetch = fetch,
): Promise<RpcResult> => {
  const patch: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(values)) {
    if (k === "phone") continue;
    const clean = v.trim();
    patch[k] = k === "lead_time_days" ? Number(clean) : clean;
  }
  if ("lead_time_days" in patch && !Number.isInteger(patch.lead_time_days))
    return { ok: false, reason: "refused" };
  if (step === "contact") {
    const first = await rpc(
      cfg,
      token,
      "store_phone_set",
      { p_store: storeId, p_phone: (values.phone ?? "").trim() },
      fetchImpl,
    );
    if (!first.ok) return first;
  }
  return rpc(
    cfg,
    token,
    "store_profile_save",
    { p_store: storeId, p_patch: patch, p_step: step },
    fetchImpl,
  );
};

/** Fiche produit (assistant en volets) : mêmes clés que `product_details_save` ; photos et stock restent sur le site pour l'instant. */
export const PRODUCT_STEPS = [
  {
    id: "identite",
    fields: ["tagline_fr", "tagline_ar", "variety", "description_fr", "description_ar"],
  },
  {
    id: "terroir",
    fields: ["origin_place", "know_how_fr", "know_how_ar", "season_fr", "season_ar"],
  },
  {
    id: "composition",
    fields: ["ingredients_fr", "ingredients_ar", "additives_fr", "storage_fr", "storage_ar"],
  },
  { id: "vente", fields: ["moq", "prep_days"] },
  {
    id: "livraison",
    fields: ["pack_weight_g", "pack_length_cm", "pack_width_cm", "pack_height_cm"],
  },
] as const;
export type ProductStepId = (typeof PRODUCT_STEPS)[number]["id"];
const PRODUCT_INT_FIELDS = new Set([
  "moq",
  "prep_days",
  "pack_weight_g",
  "pack_length_cm",
  "pack_width_cm",
  "pack_height_cm",
]);

export const fetchProductDetails = async (
  cfg: Cfg,
  token: string,
  productId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ShopProfile | null> => {
  try {
    const res = await fetchImpl(
      `${base(cfg.url)}/rest/v1/product_details?product_id=eq.${encodeURIComponent(productId)}&select=*`,
      { headers: headers(cfg, token) },
    );
    if (!res.ok) return null;
    return ((await res.json()) as ShopProfile[])[0] ?? {};
  } catch {
    return null;
  }
};

/** Enregistre un volet de la fiche ; les champs vides sont laissés tels quels, les nombres invalides refusés avant l'envoi. */
export const productStepSave = (
  cfg: Cfg,
  token: string,
  productId: string,
  step: ProductStepId,
  values: Record<string, string>,
  fetchImpl: typeof fetch = fetch,
): Promise<RpcResult> => {
  const patch: Record<string, string | number> = {};
  for (const [k, raw] of Object.entries(values)) {
    const v = raw.trim();
    if (v === "") continue;
    if (PRODUCT_INT_FIELDS.has(k)) {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0) return Promise.resolve({ ok: false, reason: "refused" });
      patch[k] = n;
    } else patch[k] = v;
  }
  return rpc(
    cfg,
    token,
    "product_details_save",
    { p_product: productId, p_patch: patch, p_step: step },
    fetchImpl,
  );
};

export type NewFormat = {
  code: string;
  unit: string;
  weightG: string;
  priceDa: string;
  qty: string;
  lot: string;
  bestBefore: string;
};

/** Ajoute un format (SKU) avec son prix, puis son stock de départ (lot, DLC/DDM) ; chaque étape est vérifiée par la base. */
export const productFormatAdd = async (
  cfg: Cfg,
  token: string,
  productId: string,
  f: NewFormat,
  fetchImpl: typeof fetch = fetch,
): Promise<RpcResult> => {
  const price = parseDinarToCentimes(f.priceDa)?.toString();
  const weight = Number(f.weightG);
  const qty = Number(f.qty || 0);
  if (
    !f.code.trim() ||
    !price ||
    !Number.isInteger(weight) ||
    weight <= 0 ||
    !Number.isInteger(qty) ||
    qty < 0
  )
    return { ok: false, reason: "refused" };
  try {
    const res = await fetchImpl(`${base(cfg.url)}/rest/v1/rpc/sku_upsert`, {
      method: "POST",
      headers: { ...headers(cfg, token), "content-type": "application/json" },
      body: JSON.stringify({
        p_product: productId,
        p_code: f.code.trim(),
        p_unit: f.unit.trim() || "unité",
        p_net_weight_g: weight,
        p_price_cents: price,
        p_audience: "b2c",
      }),
    });
    if (!res.ok)
      return { ok: false, reason: res.status === 401 || res.status === 403 ? "auth" : "refused" };
    const sku = (await res.json()) as unknown;
    if (typeof sku !== "string") return { ok: false, reason: "refused" };
    if (qty === 0) return { ok: true };
    return rpc(
      cfg,
      token,
      "stock_adjust",
      {
        p_sku: sku,
        p_lot_code: f.lot.trim() || "L1",
        p_delta: qty,
        p_best_before: /^\d{4}-\d{2}-\d{2}$/.test(f.bestBefore) ? f.bestBefore : null,
        p_reason: "stock initial (création de la fiche)",
      },
      fetchImpl,
    );
  } catch {
    return { ok: false, reason: "offline" };
  }
};

/** Envoie le produit à la modération (draft ou refusé vers soumis) ; droits et conditions vérifiés par la base. */
export const productSubmit = (
  cfg: Cfg,
  token: string,
  productId: string,
  fetchImpl: typeof fetch = fetch,
) =>
  rpc(
    cfg,
    token,
    "product_set_status",
    { p_product: productId, p_to: "submitted", p_reason: null },
    fetchImpl,
  );

export type PhotoKind = "main" | "label" | "extra";
export const PHOTO_MIMES = ["image/jpeg", "image/png", "image/webp"];

/** Ajoute une photo : enregistrement d'abord (le serveur attribue l'identifiant), puis envoi dans le bucket public `produits` ; si l'envoi échoue, l'enregistrement est retiré. */
export const productPhotoAdd = async (
  cfg: Cfg,
  token: string,
  productId: string,
  kind: PhotoKind,
  file: { body: Blob | Uint8Array; mime: string; size: number },
  fetchImpl: typeof fetch = fetch,
): Promise<RpcResult> => {
  if (!PHOTO_MIMES.includes(file.mime) || file.size <= 0) return { ok: false, reason: "refused" };
  try {
    const reg = await fetchImpl(`${base(cfg.url)}/rest/v1/rpc/product_photo_register`, {
      method: "POST",
      headers: { ...headers(cfg, token), "content-type": "application/json" },
      body: JSON.stringify({
        p_product: productId,
        p_id: null,
        p_kind: kind,
        p_mime: file.mime,
        p_size: file.size,
      }),
    });
    if (!reg.ok)
      return { ok: false, reason: reg.status === 401 || reg.status === 403 ? "auth" : "refused" };
    const id = (await reg.json()) as unknown;
    if (typeof id !== "string") return { ok: false, reason: "refused" };
    const up = await fetchImpl(`${base(cfg.url)}/storage/v1/object/produits/${productId}/${id}`, {
      method: "POST",
      headers: { ...headers(cfg, token), "content-type": file.mime },
      body: file.body as unknown as string,
    });
    if (up.ok) return { ok: true };
    await rpc(cfg, token, "product_photo_remove", { p_photo: id }, fetchImpl);
    return { ok: false, reason: "refused" };
  } catch {
    return { ok: false, reason: "offline" };
  }
};

export type ProductPhoto = { id: string; kind: PhotoKind; url: string };

export const fetchProductPhotos = async (
  cfg: Cfg,
  token: string,
  productId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ photos: ProductPhoto[]; ok: boolean } | null> => {
  try {
    const res = await fetchImpl(
      `${base(cfg.url)}/rest/v1/product_photos?product_id=eq.${encodeURIComponent(productId)}&select=id,kind,storage_path&order=position`,
      { headers: headers(cfg, token) },
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as { id: string; kind: PhotoKind; storage_path: string }[];
    const photos = rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      url: `${base(cfg.url)}/storage/v1/object/public/produits/${r.storage_path}`,
    }));
    return { photos, ok: photos.length >= 3 && photos.some((p) => p.kind === "label") };
  } catch {
    return null;
  }
};

export type Address = {
  id: string;
  label: string;
  recipient: string;
  line1: string;
  city: string;
  wilaya: string;
};

export const fetchAddresses = async (
  cfg: Cfg,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Address[] | null> => {
  try {
    const res = await fetchImpl(
      `${base(cfg.url)}/rest/v1/buyer_addresses?select=id,label,recipient,line1,city,wilaya&order=created_at.desc`,
      { headers: headers(cfg, token) },
    );
    return res.ok ? ((await res.json()) as Address[]) : null;
  } catch {
    return null;
  }
};

export const addressAdd = (
  cfg: Cfg,
  token: string,
  a: Omit<Address, "id">,
  fetchImpl: typeof fetch = fetch,
) =>
  rpc(
    cfg,
    token,
    "address_upsert",
    {
      p_label: a.label.trim(),
      p_recipient: a.recipient.trim(),
      p_line1: a.line1.trim(),
      p_city: a.city.trim(),
      p_wilaya: a.wilaya.trim(),
    },
    fetchImpl,
  );

/** Clé d'idempotence d'une commande : un double appui ou une reprise réseau ne crée qu'une commande. */
export const newCheckoutKey = () =>
  `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Modes de paiement acceptés pour tout le panier : intersection des choix de chaque produit (la base revérifie à la commande). */
export const cartPaymentMethods = async (
  cfg: Cfg,
  token: string,
  lines: CartLine[],
  fetchImpl: typeof fetch = fetch,
): Promise<string[] | null> => {
  let common: string[] | null = null;
  for (const l of lines) {
    const r = await fetchStorePayments(cfg, token, l.storeId, fetchImpl, l.productId);
    if (r.state !== "ready") return null;
    common = common === null ? r.methods : common.filter((m) => r.methods.includes(m));
  }
  return common ?? [];
};

/** Passe la commande : adresse, mode de paiement (cod, card_cib simulé, baridimob) et clé d'idempotence ; tout est revérifié par la base. */
export const checkoutPlace = (
  cfg: Cfg,
  token: string,
  addressId: string,
  method: string,
  key: string,
  fetchImpl: typeof fetch = fetch,
) =>
  rpc(
    cfg,
    token,
    "checkout_with_payment",
    { p_address: addressId, p_key: key, p_method: method },
    fetchImpl,
  );

export type DeliveryQuote = { enabled: boolean; feeCents: number | null };

/** Frais de livraison (à la charge de l'acheteur) pour l'adresse choisie, tous vendeurs du panier confondus ; feeCents null = wilaya non livrée. Calculé par la base. */
export const fetchDeliveryQuote = async (
  cfg: Cfg,
  token: string,
  addressId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DeliveryQuote | null> => {
  try {
    const res = await fetchImpl(`${base(cfg.url)}/rest/v1/rpc/cart_delivery_quote`, {
      method: "POST",
      headers: { ...headers(cfg, token), "content-type": "application/json" },
      body: JSON.stringify({ p_address: addressId }),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { enabled?: boolean; stores?: { fee_cents: number | null }[] };
    const stores = Array.isArray(j.stores) ? j.stores : [];
    const missing = stores.some((s) => s.fee_cents === null || s.fee_cents === undefined);
    return {
      enabled: j.enabled === true,
      feeCents: missing ? null : stores.reduce((n, s) => n + Number(s.fee_cents ?? 0), 0),
    };
  } catch {
    return null;
  }
};

/** `name` : nom français officiel (valeur conservée dans les profils de boutique). */
export type GeoItem = { id: string; label: string; name?: string };

/** Référentiel des wilayas (lecture publique) : l'identifiant est le code à deux chiffres. */
export const fetchWilayas = async (
  cfg: Cfg,
  token: string | null,
  locale: "fr" | "ar",
  fetchImpl: typeof fetch = fetch,
): Promise<GeoItem[] | null> => {
  try {
    const res = await fetchImpl(
      `${base(cfg.url)}/rest/v1/wilayas?select=code,name_fr,name_ar&order=code`,
      {
        headers: headers(cfg, token ?? undefined),
      },
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as { code?: string; name_fr?: string; name_ar?: string }[];
    return rows
      .filter((r) => typeof r.code === "string" && typeof r.name_fr === "string")
      .map((r) => ({
        id: r.code!,
        name: r.name_fr!,
        label: `${r.code} — ${locale === "ar" && r.name_ar ? r.name_ar : r.name_fr}`,
      }));
  } catch {
    return null;
  }
};

/** Communes d'une wilaya (chargées à la demande). */
export const fetchCommunes = async (
  cfg: Cfg,
  token: string | null,
  wilayaCode: string,
  locale: "fr" | "ar",
  fetchImpl: typeof fetch = fetch,
): Promise<GeoItem[] | null> => {
  if (!/^\d{2}$/.test(wilayaCode)) return null;
  try {
    const res = await fetchImpl(
      `${base(cfg.url)}/rest/v1/communes?select=id,name_fr,name_ar&wilaya_code=eq.${wilayaCode}&order=name_fr`,
      { headers: headers(cfg, token ?? undefined) },
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as { id?: string; name_fr?: string; name_ar?: string }[];
    return rows
      .filter((r) => typeof r.id === "string" && typeof r.name_fr === "string")
      .map((r) => ({
        id: r.id!,
        name: r.name_fr!,
        label: locale === "ar" && r.name_ar ? r.name_ar : r.name_fr!,
      }));
  } catch {
    return null;
  }
};

/** Enregistre une adresse avec wilaya (code) et commune du référentiel ; la base valide l'appartenance de la commune à la wilaya. */
export const addressSave = (
  cfg: Cfg,
  token: string,
  a: { label: string; recipient: string; line1: string; wilaya: string; commune: string },
  fetchImpl: typeof fetch = fetch,
) =>
  rpc(
    cfg,
    token,
    "address_save",
    {
      p_label: a.label.trim(),
      p_recipient: a.recipient.trim(),
      p_line1: a.line1.trim(),
      p_wilaya: a.wilaya,
      p_commune: a.commune,
    },
    fetchImpl,
  );

/** Filtre insensible à la casse et aux accents pour les listes de choix (wilayas, communes). */
export const filterGeo = (items: GeoItem[], term: string, max = 6): GeoItem[] => {
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const q = norm(term.trim());
  if (!q) return items.slice(0, max);
  return items.filter((i) => norm(i.label).includes(q)).slice(0, max);
};

// ---------- Avis vérifiés et tickets de support (acheteur) ----------
export type OrderProduct = { productId: string; name: string };

/** Produits d'une commande de l'acheteur (RLS : les siennes seulement), pour laisser un avis par produit. */
export const fetchOrderProducts = async (
  cfg: Cfg,
  token: string,
  orderId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<OrderProduct[] | null> => {
  try {
    // Opération serveur contrôlant la propriété : indépendante de la visibilité actuelle du catalogue.
    const res = await fetchImpl(`${base(cfg.url)}/rest/v1/rpc/order_review_products`, {
      method: "POST",
      headers: { ...headers(cfg, token), "content-type": "application/json" },
      body: JSON.stringify({ p_order: orderId }),
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as { product_id?: unknown; name?: unknown }[];
    return rows
      .filter((r) => typeof r.product_id === "string" && typeof r.name === "string")
      .map((r) => ({ productId: r.product_id as string, name: r.name as string }));
  } catch {
    return null;
  }
};

export type FeedbackError = "rating" | "body" | "subject";
/** Mêmes bornes que la base : note de 1 à 5, texte de 3 à 1 500 caractères. */
export const validateReview = (rating: number, body: string): FeedbackError | null => {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return "rating";
  const n = body.trim().length;
  return n < 3 || n > 1500 ? "body" : null;
};
/** Mêmes bornes que la base : objet de 3 à 150 caractères, message de 1 à 3 000. */
export const validateTicket = (subject: string, body: string): FeedbackError | null => {
  const s = subject.trim().length;
  if (s < 3 || s > 150) return "subject";
  const n = body.trim().length;
  return n < 1 || n > 3000 ? "body" : null;
};

export const reviewSubmit = (
  cfg: Cfg,
  token: string,
  r: { productId: string; orderId: string; rating: number; body: string },
  fetchImpl: typeof fetch = fetch,
): Promise<RpcResult> =>
  rpc(
    cfg,
    token,
    "product_review_submit",
    { p_product: r.productId, p_order: r.orderId, p_rating: r.rating, p_body: r.body.trim() },
    fetchImpl,
  );

export type TicketRow = {
  id: string;
  subject: string;
  status: "open" | "pending" | "closed";
  updated_at: string;
};
export type TicketMessage = { id: number; staff: boolean; body: string; created_at: string };

// Filtre explicite sur le demandeur : un compte du support lit toutes les demandes par RLS, mais « mes demandes » ne sont que les siennes.
export const fetchMyTickets = async (
  cfg: Cfg,
  token: string,
  userId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<TicketRow[] | null> => {
  try {
    const res = await fetchImpl(
      `${base(cfg.url)}/rest/v1/support_tickets?select=id,subject,status,updated_at&requester_id=eq.${encodeURIComponent(userId)}&order=updated_at.desc&limit=50`,
      { headers: headers(cfg, token) },
    );
    return res.ok ? ((await res.json()) as TicketRow[]) : null;
  } catch {
    return null;
  }
};

export const fetchTicketMessages = async (
  cfg: Cfg,
  token: string,
  ticketId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<TicketMessage[] | null> => {
  try {
    const res = await fetchImpl(
      `${base(cfg.url)}/rest/v1/ticket_messages?select=id,staff,body,created_at&ticket_id=eq.${encodeURIComponent(ticketId)}&order=id.asc`,
      { headers: headers(cfg, token) },
    );
    return res.ok ? ((await res.json()) as TicketMessage[]) : null;
  } catch {
    return null;
  }
};

export const ticketOpen = (
  cfg: Cfg,
  token: string,
  t: { subject: string; body: string; orderId?: string | null },
  fetchImpl: typeof fetch = fetch,
): Promise<RpcResult> =>
  rpc(
    cfg,
    token,
    "ticket_open",
    { p_subject: t.subject.trim(), p_body: t.body.trim(), p_order: t.orderId ?? null },
    fetchImpl,
  );

export const ticketReply = (
  cfg: Cfg,
  token: string,
  ticketId: string,
  body: string,
  fetchImpl: typeof fetch = fetch,
): Promise<RpcResult> =>
  rpc(cfg, token, "ticket_reply", { p_ticket: ticketId, p_body: body.trim() }, fetchImpl);

export const ticketClose = (
  cfg: Cfg,
  token: string,
  ticketId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<RpcResult> => rpc(cfg, token, "ticket_close", { p_ticket: ticketId }, fetchImpl);

export type ReorderResult =
  | { ok: true; added: number; skipped: { sku: string; reason: string }[] }
  | { ok: false; reason: "auth" | "refused" | "offline" };

/** Réassort : remet au panier les lignes d'une commande passée ; la base réapplique les règles actuelles et signale les lignes refusées. */
export const orderReorder = async (
  cfg: Cfg,
  token: string,
  orderId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ReorderResult> => {
  try {
    const res = await fetchImpl(`${base(cfg.url)}/rest/v1/rpc/order_reorder`, {
      method: "POST",
      headers: { ...headers(cfg, token), "content-type": "application/json" },
      body: JSON.stringify({ p_order: orderId }),
    });
    if (!res.ok)
      return { ok: false, reason: res.status === 401 || res.status === 403 ? "auth" : "refused" };
    const body = (await res.json()) as { added?: unknown; skipped?: unknown };
    const skipped = Array.isArray(body.skipped)
      ? (body.skipped as { sku?: unknown; reason?: unknown }[])
          .filter((x) => typeof x.sku === "string" && typeof x.reason === "string")
          .map((x) => ({ sku: x.sku as string, reason: x.reason as string }))
      : [];
    return { ok: true, added: typeof body.added === "number" ? body.added : 0, skipped };
  } catch {
    return { ok: false, reason: "offline" };
  }
};

/** Suppression de compte (exigence des stores) : la base n'efface que le compte de l'appelant et refuse tant qu'il possède une organisation ou un rôle actif. */
export const accountErase = (cfg: Cfg, token: string, fetchImpl: typeof fetch = fetch) =>
  rpc(cfg, token, "account_erase", {}, fetchImpl);
