import { useEffect, useRef, useState } from "react";
import { Linking, TextInput, View } from "react-native";
import {
  addressSave,
  fetchWilayas,
  fetchCommunes,
  filterGeo,
  type GeoItem,
  cartPaymentMethods,
  cartSetItem,
  checkoutPlace,
  fetchAddresses,
  fetchCart,
  fetchDeliveryQuote,
  createLatest,
  checkoutGate,
  type DeliveryQuote,
  type QuotePhase,
  newCheckoutKey,
  type Address,
  fetchMyOrders,
  formatDinar,
  orderCancel,
  orderReorder,
  toCentimes,
  type CartLine,
  type OrderRow,
  type ViewState,
} from "@mentouji/domain";
import { intlLocale, type Locale, otherLocale, t } from "@mentouji/i18n";
import {
  Card,
  OrderTimeline,
  type Auth,
  ListRow,
  LoginForm,
  PrimaryButton,
  StateCard,
  Txt,
} from "@mentouji/ui-native";
import { CFG, WEB_URL } from "../data";
import { MyTickets, OrderReview } from "./feedback";

const money = (locale: Locale, cents: number) =>
  formatDinar(toCentimes(String(cents)), intlLocale(locale));

/** Wilaya puis commune dépendante : filtre de saisie + quelques propositions ; la commune se charge à la demande. */
const GeoPicker = ({
  locale,
  auth,
  wilaya,
  commune,
  onWilaya,
  onCommune,
}: {
  locale: Locale;
  auth: Auth;
  wilaya: string | null;
  commune: string | null;
  onWilaya: (id: string) => void;
  onCommune: (id: string) => void;
}) => {
  const [wilayas, setWilayas] = useState<GeoItem[]>([]);
  const [communes, setCommunes] = useState<GeoItem[] | null>(null);
  const [wTerm, setWTerm] = useState("");
  const [cTerm, setCTerm] = useState("");
  useEffect(() => {
    if (!CFG) return;
    void (async () => {
      const tok = await auth.token();
      setWilayas((await fetchWilayas(CFG!, tok, locale)) ?? []);
    })();
  }, [locale, auth.session]);
  useEffect(() => {
    setCommunes(null);
    setCTerm("");
    if (!CFG || !wilaya) return;
    let live = true; // une réponse d'une wilaya précédente ne doit pas remplacer la liste courante
    void (async () => {
      const tok = await auth.token();
      const r = await fetchCommunes(CFG!, tok, wilaya, locale);
      if (live) setCommunes(r ?? []);
    })();
    return () => {
      live = false;
    };
  }, [wilaya, locale]);
  const input = {
    minHeight: 44,
    borderWidth: 1,
    borderColor: "#E4D9C4",
    borderRadius: 10,
    paddingHorizontal: 12,
    textAlign: locale === "ar" ? ("right" as const) : ("left" as const),
    color: "#1F2A14",
  };
  const chosenW = wilayas.find((w) => w.id === wilaya);
  const chosenC = communes?.find((c) => c.id === commune);
  return (
    <View style={{ gap: 6 }}>
      <Txt locale={locale} bold>
        {`${t(locale, "cart.field.wilaya")} : ${chosenW?.label ?? "—"}`}
      </Txt>
      <TextInput
        accessibilityLabel={t(locale, "cart.field.wilaya")}
        placeholder={t(locale, "cartm.geo.search")}
        placeholderTextColor="#596047"
        value={wTerm}
        onChangeText={setWTerm}
        style={input}
      />
      {filterGeo(wilayas, wTerm).map((w) => (
        <PrimaryButton
          key={w.id}
          locale={locale}
          label={`${wilaya === w.id ? "● " : "○ "}${w.label}`}
          onPress={() => onWilaya(w.id)}
        />
      ))}
      {wilaya ? (
        <>
          <Txt locale={locale} bold>
            {`${t(locale, "cart.field.city")} : ${chosenC?.label ?? "—"}`}
          </Txt>
          {communes === null ? (
            <Txt locale={locale}>{t(locale, "cart.field.loading")}</Txt>
          ) : (
            <>
              <TextInput
                accessibilityLabel={t(locale, "cart.field.city")}
                placeholder={t(locale, "cartm.geo.search")}
                placeholderTextColor="#596047"
                value={cTerm}
                onChangeText={setCTerm}
                style={input}
              />
              {filterGeo(communes, cTerm).map((c) => (
                <PrimaryButton
                  key={c.id}
                  locale={locale}
                  label={`${commune === c.id ? "● " : "○ "}${c.label}`}
                  onPress={() => onCommune(c.id)}
                />
              ))}
            </>
          )}
        </>
      ) : null}
    </View>
  );
};

export const Cart = ({
  locale,
  auth,
  demo,
  onOrdered,
}: {
  locale: Locale;
  auth: Auth;
  demo: boolean;
  onOrdered?: () => void;
}) => {
  const [state, setState] = useState<ViewState>("loading");
  const [lines, setLines] = useState<CartLine[]>([]);
  const [n, setN] = useState(0);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressId, setAddressId] = useState<string | null>(null);
  const [methods, setMethods] = useState<string[] | null>(null);
  const [method, setMethod] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<"" | "error" | "ordered" | "orderedProof">("");
  const [key, setKey] = useState(newCheckoutKey());
  const [quote, setQuote] = useState<DeliveryQuote | null>(null);
  const [phase, setPhase] = useState<QuotePhase>("idle");
  const [busy, setBusy] = useState(false);
  const quoteGuard = useRef(createLatest()).current;
  // Le frais dépend de l'adresse ET du contenu du panier : à chaque changement l'ancien montant est invalidé tout de suite
  // et seule la réponse de la dernière requête est retenue (réseau lent, changement rapide d'adresse).
  const cartSignature = lines.map((l) => `${l.skuId}:${l.quantity}`).join("|");
  useEffect(() => {
    setQuote(null);
    if (!CFG || !auth.session || !addressId || lines.length === 0) return setPhase("idle");
    setPhase("loading");
    const id = quoteGuard.next();
    void (async () => {
      const tok = await auth.token();
      const q = tok ? await fetchDeliveryQuote(CFG!, tok, addressId) : null;
      if (!quoteGuard.isCurrent(id)) return;
      setQuote(q);
      setPhase(q ? "ready" : "error");
    })();
    return () => quoteGuard.cancel();
  }, [auth.session, addressId, cartSignature, n]);
  const loadGuard = useRef(createLatest()).current;
  useEffect(() => {
    if (!CFG || !auth.session) return;
    const id = loadGuard.next();
    void (async () => {
      const tok = await auth.token();
      if (!loadGuard.isCurrent(id)) return;
      if (!tok) return setState("forbidden");
      const r = await fetchCart(CFG, tok);
      if (!loadGuard.isCurrent(id)) return;
      setLines(r.items);
      setState(r.state);
      const a = await fetchAddresses(CFG, tok);
      if (!loadGuard.isCurrent(id)) return;
      if (a) {
        setAddresses(a);
        setAddressId((cur) => (cur && a.some((x) => x.id === cur) ? cur : (a[0]?.id ?? null)));
      }
      if (r.items.length) {
        const m = await cartPaymentMethods(CFG, tok, r.items);
        if (!loadGuard.isCurrent(id)) return;
        setMethods(m);
        setMethod((cur) => (cur && m?.includes(cur) ? cur : (m?.[0] ?? null)));
      }
    })();
    return () => loadGuard.cancel();
  }, [auth.session, n]);
  if (demo) return <Txt locale={locale}>{t(locale, "cart.empty")}</Txt>;
  if (!auth.session) return <LoginForm locale={locale} auth={auth} />;
  const total = lines.reduce((sum, l) => sum + l.priceCents * l.quantity, 0);
  const run = async (fn: (tok: string) => Promise<{ ok: boolean }>) => {
    const tok = await auth.token();
    const r = tok ? await fn(tok) : { ok: false };
    setMsg(r.ok ? "" : "error");
    if (r.ok) setN((x) => x + 1);
    return r.ok;
  };
  const setQty = (l: CartLine, q: number) => run((tok) => cartSetItem(CFG!, tok, l.skuId, q));
  const saveAddress = async () => {
    if (!form.wilaya || !form.commune) return setMsg("error");
    const ok = await run((tok) =>
      addressSave(CFG!, tok, {
        label: form.label ?? "",
        recipient: form.recipient ?? "",
        line1: form.line1 ?? "",
        wilaya: form.wilaya!,
        commune: form.commune!,
      }),
    );
    if (ok) setForm({});
  };
  const gate = checkoutGate({
    hasAddress: Boolean(addressId),
    hasMethod: Boolean(method),
    busy,
    phase,
    quote,
  });
  const order = async () => {
    if (gate !== "ok" || !addressId || !method) return;
    setBusy(true);
    try {
      // La clé d'idempotence reste la même jusqu'au succès : un double appui ou une reprise réseau ne crée qu'une commande.
      const ok = await run((tok) => checkoutPlace(CFG!, tok, addressId, method, key));
      if (!ok) return;
      setKey(newCheckoutKey());
      setMsg(method === "baridimob" ? "orderedProof" : "ordered");
      onOrdered?.();
    } finally {
      setBusy(false);
    }
  };
  const field = (k: string) => (
    <TextInput
      key={k}
      accessibilityLabel={t(locale, `cart.field.${k}` as never)}
      placeholder={t(locale, `cart.field.${k}` as never)}
      placeholderTextColor="#596047"
      value={form[k] ?? ""}
      onChangeText={(v) => setForm((x) => ({ ...x, [k]: v }))}
      style={{
        minHeight: 44,
        borderWidth: 1,
        borderColor: "#E4D9C4",
        borderRadius: 10,
        paddingHorizontal: 12,
        textAlign: locale === "ar" ? "right" : "left",
        color: "#1F2A14",
      }}
    />
  );
  return (
    <View style={{ gap: 12 }}>
      <Txt locale={locale} size={22} bold serif>
        {t(locale, "cart.title")}
      </Txt>
      {msg === "error" ? (
        <Txt locale={locale} color="#A64B25">
          {t(locale, "cart.error")}
        </Txt>
      ) : null}
      {msg === "ordered" || msg === "orderedProof" ? (
        <Card>
          <Txt locale={locale} bold>
            {t(locale, "cartm.ordered")}
          </Txt>
          {msg === "orderedProof" ? <Txt locale={locale}>{t(locale, "cartm.proof")}</Txt> : null}
        </Card>
      ) : null}
      {state === "ready" ? (
        <Card style={{ gap: 6 }}>
          {lines.map((l) => (
            <View key={l.skuId} style={{ gap: 6 }}>
              <ListRow
                locale={locale}
                icon="cart"
                title={l.name}
                subtitle={`× ${l.quantity}`}
                trailing={money(locale, l.priceCents * l.quantity)}
              />
              <View style={{ flexDirection: "row", gap: 8 }}>
                <PrimaryButton
                  locale={locale}
                  label="−"
                  onPress={() => void setQty(l, l.quantity - 1)}
                />
                <PrimaryButton
                  locale={locale}
                  label="+"
                  onPress={() => void setQty(l, l.quantity + 1)}
                />
                <PrimaryButton
                  locale={locale}
                  label={t(locale, "cartm.remove")}
                  onPress={() => void setQty(l, 0)}
                />
              </View>
            </View>
          ))}
          <Txt locale={locale} bold>
            {`${t(locale, "cart.total")} : ${money(locale, total)}`}
          </Txt>
          {quote?.enabled ? (
            <Txt locale={locale} bold>
              {quote.feeCents === null
                ? `${t(locale, "cart.delivery")} ${t(locale, "cart.delivery.none")}`
                : `${t(locale, "cart.delivery")} ${money(locale, quote.feeCents)} — ${t(locale, "cart.payable")} ${money(locale, total + quote.feeCents)}`}
            </Txt>
          ) : (
            <Txt locale={locale} size={12} color="#596047">
              {t(locale, "product.delivery.unknown")}
            </Txt>
          )}
        </Card>
      ) : state === "empty" ? (
        <Txt locale={locale}>{t(locale, "cart.empty")}</Txt>
      ) : (
        <StateCard state={state} locale={locale} onRetry={() => setN((x) => x + 1)} />
      )}
      {state === "ready" ? (
        <>
          <Txt locale={locale} bold>
            {t(locale, "cart.address")}
          </Txt>
          <Card style={{ gap: 6 }}>
            {addresses.map((a) => (
              <PrimaryButton
                key={a.id}
                locale={locale}
                label={`${addressId === a.id ? "● " : "○ "}${a.label} — ${a.recipient}, ${a.line1}, ${a.city}`}
                onPress={() => setAddressId(a.id)}
              />
            ))}
            <Txt locale={locale} bold>
              {t(locale, "cart.newAddress")}
            </Txt>
            {["label", "recipient", "line1"].map(field)}
            <GeoPicker
              locale={locale}
              auth={auth}
              wilaya={form.wilaya ?? null}
              commune={form.commune ?? null}
              onWilaya={(id) => setForm((x) => ({ ...x, wilaya: id, commune: "" }))}
              onCommune={(id) => setForm((x) => ({ ...x, commune: id }))}
            />
            <PrimaryButton
              locale={locale}
              label={t(locale, "cart.addAddress")}
              onPress={() => void saveAddress()}
            />
          </Card>
          <Txt locale={locale} bold>
            {t(locale, "pay.method")}
          </Txt>
          <Card style={{ gap: 6 }}>
            {methods === null ? (
              <Txt locale={locale}>{t(locale, "cartm.nomethod")}</Txt>
            ) : methods.length === 0 ? (
              <Txt locale={locale}>{t(locale, "cartm.nomethod")}</Txt>
            ) : (
              methods.map((m) => (
                <PrimaryButton
                  key={m}
                  locale={locale}
                  label={`${method === m ? "● " : "○ "}${t(locale, `pay.method.${m}` as never)}`}
                  onPress={() => setMethod(m)}
                />
              ))
            )}
          </Card>
          <Txt locale={locale} size={12} color="#596047">
            {t(locale, "cart.simulated")}
          </Txt>
          {gate === "wait" || gate === "unknown" || gate === "unserved" ? (
            <Txt locale={locale} size={12} color="#A64B25">
              {t(
                locale,
                gate === "wait"
                  ? "cartm.quote.wait"
                  : gate === "unserved"
                    ? "cartm.quote.unserved"
                    : "cartm.quote.error",
              )}
            </Txt>
          ) : null}
          {gate === "unknown" ? (
            <PrimaryButton
              locale={locale}
              label={t(locale, "action.retry")}
              onPress={() => setN((x) => x + 1)}
            />
          ) : null}
          <PrimaryButton
            locale={locale}
            label={t(locale, "cart.checkout")}
            disabled={gate !== "ok"}
            onPress={() => void order()}
          />
        </>
      ) : null}
    </View>
  );
};

export const Orders = ({ locale, auth, demo }: { locale: Locale; auth: Auth; demo: boolean }) => {
  const [state, setState] = useState<ViewState>("loading");
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [n, setN] = useState(0);
  const [failed, setFailed] = useState(false);
  const [reorderMsg, setReorderMsg] = useState("");
  const reorderBusy = useRef(false);
  const loadGuard = useRef(createLatest()).current;
  useEffect(() => {
    if (!CFG || !auth.session) return;
    const id = loadGuard.next();
    void (async () => {
      const tok = await auth.token();
      if (!loadGuard.isCurrent(id)) return;
      if (!tok) return setState("forbidden");
      const r = await fetchMyOrders(CFG, tok);
      if (!loadGuard.isCurrent(id)) return;
      setRows(r.items);
      setState(r.state);
    })();
    return () => loadGuard.cancel();
  }, [auth.session, n]);
  // Annulation d'une commande en attente de preuve de paiement (statuts annulables décidés par la base).
  const cancel = async (id: string) => {
    const tok = await auth.token();
    const r = tok ? await orderCancel(CFG!, tok, id, "") : { ok: false };
    setFailed(!r.ok);
    if (r.ok) setN((x) => x + 1);
  };
  const reorder = async (id: string) => {
    // une reprise additionne les quantités : un second appui pendant la requête est ignoré
    if (reorderBusy.current) return;
    reorderBusy.current = true;
    try {
      await runReorder(id);
    } finally {
      reorderBusy.current = false;
    }
  };
  const runReorder = async (id: string) => {
    const tok = await auth.token();
    const r = tok ? await orderReorder(CFG!, tok, id) : null;
    setReorderMsg(
      r?.ok
        ? `${t(locale, "cart.reorder.result")} ${r.added} — ${t(locale, "cart.reorder.skipped")} ${r.skipped.length}`
        : t(locale, "orders.reorder.error"),
    );
  };
  if (demo) return <Txt locale={locale}>{t(locale, "orders.empty")}</Txt>;
  if (!auth.session) return <LoginForm locale={locale} auth={auth} />;
  return (
    <View style={{ gap: 12 }}>
      <Txt locale={locale} size={22} bold serif>
        {t(locale, "orders.title")}
      </Txt>
      {failed ? (
        <Txt locale={locale} color="#A64B25">
          {t(locale, "sellerorders.error")}
        </Txt>
      ) : null}
      {reorderMsg ? <Txt locale={locale}>{reorderMsg}</Txt> : null}
      {state === "ready" ? (
        <Card>
          {rows.map((o) => (
            <View key={o.id} style={{ gap: 10, paddingVertical: 6 }}>
              <ListRow
                locale={locale}
                icon="bag"
                title={money(locale, Number(o.total_cents))}
                subtitle={`${new Intl.DateTimeFormat(intlLocale(locale)).format(new Date(o.created_at))} — ${t(locale, `orders.status.${o.status}` as never)}`}
              />
              <OrderTimeline locale={locale} status={o.status} color="#397D24" />
              <PrimaryButton
                locale={locale}
                label={t(locale, "orders.reorder")}
                onPress={() => void reorder(o.id)}
              />
              {o.status === "delivered" ? (
                <OrderReview locale={locale} auth={auth} orderId={o.id} />
              ) : null}
              {o.status === "awaiting_payment" ? (
                <PrimaryButton
                  locale={locale}
                  label={t(locale, "orders.cancel")}
                  onPress={() => void cancel(o.id)}
                />
              ) : null}
            </View>
          ))}
        </Card>
      ) : (
        <StateCard
          state={state}
          locale={locale}
          onRetry={() => {
            // Relance réellement la lecture : l'incrément déclenche l'effet de chargement (avant, seul l'état repassait à « loading »).
            setState("loading");
            setN((x) => x + 1);
          }}
        />
      )}
    </View>
  );
};

export const Profile = ({
  locale,
  auth,
  demo,
  onLocale,
  hasBusiness,
  inBusiness,
  onSpace,
}: {
  locale: Locale;
  auth: Auth;
  demo: boolean;
  onLocale: () => void;
  hasBusiness: boolean;
  inBusiness: boolean;
  onSpace: (s: "public" | "business") => void;
}) => (
  <View style={{ gap: 12 }}>
    <Txt locale={locale} size={22} bold serif>
      {t(locale, inBusiness ? "biz.account.title" : "profile.title")}
    </Txt>
    <PrimaryButton locale={locale} label={t(locale, "locale.switch")} onPress={onLocale} />
    {hasBusiness ? (
      <PrimaryButton
        locale={locale}
        label={t(locale, inBusiness ? "profile.public" : "profile.business")}
        onPress={() => onSpace(inBusiness ? "public" : "business")}
      />
    ) : (
      <Card style={{ gap: 8 }}>
        <Txt locale={locale} size={15} bold>
          {t(locale, "biz.link")}
        </Txt>
        <Txt locale={locale} size={12} color="#596047">
          {t(locale, "biz.link.hint")}
        </Txt>
        {WEB_URL ? (
          <PrimaryButton
            locale={locale}
            label={t(locale, "biz.link")}
            onPress={() =>
              void Linking.openURL(`${WEB_URL.replace(/\/$/, "")}/${locale}/candidature`)
            }
          />
        ) : null}
      </Card>
    )}
    {WEB_URL ? (
      <PrimaryButton
        locale={locale}
        label={t(locale, "privacy.policy")}
        onPress={() =>
          void Linking.openURL(`${WEB_URL.replace(/\/$/, "")}/${locale}/confidentialite`)
        }
      />
    ) : null}
    {!demo && !auth.session ? <LoginForm locale={locale} auth={auth} /> : null}
    {!demo && auth.session ? <MyTickets locale={locale} auth={auth} /> : null}
    {auth.session ? (
      <PrimaryButton
        locale={locale}
        label={t(locale, "auth.logout")}
        onPress={() => void auth.logout()}
      />
    ) : null}
    <Txt locale={locale} size={11} color="#596047">
      {otherLocale(locale) === "ar" ? "FR" : "AR"}
    </Txt>
  </View>
);
