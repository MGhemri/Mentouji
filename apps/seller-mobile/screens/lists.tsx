import { useEffect, useState } from "react";
import { Switch, TextInput, View } from "react-native";
import {
  DEMO_PRO,
  DEMO_PRODUCTS,
  fetchMyInvoices,
  fetchPaymentSettings,
  productPaymentChoicesSet,
  storePaymentChoicesSet,
  type PayChoices,
  type PaymentSettings,
  ORDER_NEXT,
  orderAdvance,
  orderCancel,
  orderRefuseDelivery,
  fetchMyOrders,
  fetchProducts,
  formatDinar,
  toCentimes,
  type InvoiceRow,
  type MyStore,
  type OrderRow,
  type ProductSummary,
  type ViewState,
} from "@mentouji/domain";
import { intlLocale, type Locale, t } from "@mentouji/i18n";
import {
  type Auth,
  Card,
  ListRow,
  OrderTimeline,
  PrimaryButton,
  StateCard,
  Txt,
} from "@mentouji/ui-native";
import { CFG } from "../data";
import { ProductSheet } from "./sheet";

const money = (locale: Locale, cents: number) =>
  formatDinar(toCentimes(String(cents)), intlLocale(locale));
const date = (locale: Locale, iso: string) =>
  new Intl.DateTimeFormat(intlLocale(locale)).format(new Date(iso));

const useLoad = <T,>(
  auth: Auth,
  run: (token: string) => Promise<{ state: ViewState; items: T[] }>,
) => {
  const [state, setState] = useState<ViewState>("loading");
  const [items, setItems] = useState<T[]>([]);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!CFG || !auth.session) return;
    void (async () => {
      setState("loading");
      const tok = await auth.token();
      if (!tok) return setState("forbidden");
      const r = await run(tok);
      setItems(r.items);
      setState(r.state);
    })();
  }, [auth.session, n]);
  return { state, items, retry: () => setN((x) => x + 1) };
};

const Frame = ({
  locale,
  title,
  state,
  retry,
  children,
}: {
  locale: Locale;
  title: string;
  state: ViewState;
  retry: () => void;
  children: React.ReactNode;
}) => (
  <View style={{ gap: 12 }}>
    <Txt locale={locale} size={22} bold serif>
      {title}
    </Txt>
    {state === "ready" ? (
      <Card>{children}</Card>
    ) : (
      <StateCard state={state} locale={locale} onRetry={retry} />
    )}
  </View>
);

const CANCELLABLE = ["paid_simulated", "awaiting_payment", "preparing"];

export const ProOrders = ({ locale, auth }: { locale: Locale; auth: Auth }) => {
  const l = useLoad<OrderRow>(auth, (tok) => fetchMyOrders(CFG!, tok, fetch, 50));
  const [failed, setFailed] = useState(false);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const act = async (run: (tok: string) => Promise<{ ok: boolean }>) => {
    const tok = await auth.token();
    const r = tok ? await run(tok) : { ok: false };
    setFailed(!r.ok);
    if (r.ok) l.retry();
  };
  return (
    <Frame locale={locale} title={t(locale, "pro.orders.title")} state={l.state} retry={l.retry}>
      {failed ? (
        <Txt locale={locale} color="#A64B25">
          {t(locale, "sellerorders.error")}
        </Txt>
      ) : null}
      {l.items.map((o) => {
        const next = ORDER_NEXT[o.status];
        const reason = reasons[o.id] ?? "";
        return (
          <View key={o.id} style={{ gap: 10, paddingVertical: 6 }}>
            <ListRow
              locale={locale}
              icon="box"
              title={money(locale, Number(o.total_cents))}
              subtitle={`${date(locale, o.created_at)} — ${t(locale, `orders.status.${o.status}` as never)}`}
            />
            <OrderTimeline locale={locale} status={o.status} color="#B87500" />
            {next ? (
              <PrimaryButton
                locale={locale}
                label={t(locale, `sellerorders.to.${next}` as never)}
                onPress={() => void act((tok) => orderAdvance(CFG!, tok, o.id, next))}
              />
            ) : null}
            {o.status === "shipped" && o.payment_method === "cod" ? (
              <View style={{ gap: 6 }}>
                <TextInput
                  accessibilityLabel={t(locale, "sellerorders.refuse.reason")}
                  placeholder={t(locale, "sellerorders.refuse.reason")}
                  placeholderTextColor="#596047"
                  value={reason}
                  onChangeText={(v) => setReasons((r) => ({ ...r, [o.id]: v }))}
                  style={{
                    minHeight: 44,
                    borderWidth: 1,
                    borderColor: "#E4D9C4",
                    borderRadius: 10,
                    paddingHorizontal: 12,
                    textAlign: locale === "ar" ? "right" : "left",
                  }}
                />
                <PrimaryButton
                  locale={locale}
                  label={t(locale, "sellerorders.refuse")}
                  onPress={() => void act((tok) => orderRefuseDelivery(CFG!, tok, o.id, reason))}
                />
              </View>
            ) : null}
            {CANCELLABLE.includes(o.status) ? (
              <PrimaryButton
                locale={locale}
                label={t(locale, "orders.cancel")}
                onPress={() => void act((tok) => orderCancel(CFG!, tok, o.id, ""))}
              />
            ) : null}
          </View>
        );
      })}
    </Frame>
  );
};

const NONE: PayChoices = { cod: false, card: false, baridimob: false };

/** Trois interrupteurs de paiement (livraison, carte CIB/Edahabia, BaridiMob) ; modifiables à tout moment. */
const PayEditor = ({
  locale,
  initial,
  canUseStore,
  initialUseStore,
  onSave,
}: {
  locale: Locale;
  initial: PayChoices;
  canUseStore: boolean;
  initialUseStore: boolean;
  onSave: (useStore: boolean, c: PayChoices) => Promise<boolean>;
}) => {
  const [c, setC] = useState(initial);
  const [useStore, setUseStore] = useState(initialUseStore);
  const [msg, setMsg] = useState<"ok" | "error" | null>(null);
  const row = (label: string, value: boolean, set: (v: boolean) => void, off = false) => (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        minHeight: 44,
      }}
    >
      <Txt locale={locale} size={14}>
        {label}
      </Txt>
      <Switch accessibilityLabel={label} value={value} disabled={off} onValueChange={set} />
    </View>
  );
  return (
    <View style={{ gap: 4 }}>
      {canUseStore ? row(t(locale, "sellerpay.usestore"), useStore, setUseStore) : null}
      {row(t(locale, "pay.method.cod"), c.cod, (v) => setC({ ...c, cod: v }), useStore)}
      {row(t(locale, "sellerpay.card"), c.card, (v) => setC({ ...c, card: v }), useStore)}
      {row(
        t(locale, "sellerpay.baridimob"),
        c.baridimob,
        (v) => setC({ ...c, baridimob: v }),
        useStore,
      )}
      <Txt locale={locale} size={12} color="#596047">
        {t(locale, "sellerpay.atleast")}
      </Txt>
      {msg === "error" ? (
        <Txt locale={locale} color="#A64B25">
          {t(locale, "sellerorders.error")}
        </Txt>
      ) : null}
      <PrimaryButton
        locale={locale}
        label={t(locale, "sellerpay.save")}
        onPress={() => void onSave(useStore, c).then((ok) => setMsg(ok ? "ok" : "error"))}
      />
    </View>
  );
};

export const ProProducts = ({
  locale,
  auth,
  stores,
}: {
  locale: Locale;
  auth: Auth;
  stores: MyStore[];
}) => {
  const l = useLoad<ProductSummary>(auth, (tok) =>
    stores.length
      ? fetchProducts(CFG!, { token: tok, storeIds: stores.map((s) => s.id), limit: 100 })
      : Promise.resolve({ state: "empty" as const, items: [] }),
  );
  const [pay, setPay] = useState<PaymentSettings | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  useEffect(() => {
    if (!CFG || !auth.session || stores.length === 0) return;
    void (async () => {
      const tok = await auth.token();
      if (tok)
        setPay(
          await fetchPaymentSettings(
            CFG!,
            tok,
            stores.map((s) => s.id),
          ),
        );
    })();
  }, [auth.session, stores.length]);
  const save = (run: (tok: string) => Promise<{ ok: boolean }>) => async () => {
    const tok = await auth.token();
    return tok ? (await run(tok)).ok : false;
  };
  return (
    <View style={{ gap: 16 }}>
      {pay?.state === "ready"
        ? stores.map((st) => (
            <View key={st.id} style={{ gap: 8 }}>
              <Txt locale={locale} size={16} bold serif>
                {`${t(locale, "sellerpay.choices")} — ${st.name}`}
              </Txt>
              <Card>
                <PayEditor
                  locale={locale}
                  initial={pay.store[st.id] ?? NONE}
                  canUseStore={false}
                  initialUseStore={false}
                  onSave={(_u, c) => save((tok) => storePaymentChoicesSet(CFG!, tok, st.id, c))()}
                />
              </Card>
            </View>
          ))
        : null}
      <Frame
        locale={locale}
        title={t(locale, "pro.products.title")}
        state={l.state}
        retry={l.retry}
      >
        {l.items.map((p) => {
          const own = pay?.product[p.id];
          return (
            <View key={p.id} style={{ gap: 8 }}>
              <ListRow
                locale={locale}
                icon="box"
                title={locale === "ar" && p.name_ar ? p.name_ar : p.name_fr}
                subtitle={p.origin ?? undefined}
                trailing={p.priceCents == null ? undefined : money(locale, p.priceCents)}
                onPress={() => setOpen(open === p.id ? null : p.id)}
              />
              {open === p.id ? (
                <PrimaryButton
                  locale={locale}
                  label={t(locale, sheet === p.id ? "sheetm.close" : "sheetm.open")}
                  onPress={() => setSheet(sheet === p.id ? null : p.id)}
                />
              ) : null}
              {open === p.id && sheet === p.id ? (
                <ProductSheet locale={locale} auth={auth} productId={p.id} />
              ) : null}
              {open === p.id && pay?.state === "ready" ? (
                <PayEditor
                  locale={locale}
                  initial={own ?? pay.store[p.storeId ?? ""] ?? NONE}
                  canUseStore
                  initialUseStore={!own}
                  onSave={(u, c) =>
                    save((tok) => productPaymentChoicesSet(CFG!, tok, p.id, u, c))()
                  }
                />
              ) : null}
            </View>
          );
        })}
      </Frame>
    </View>
  );
};

export const ProFinance = ({ locale, auth }: { locale: Locale; auth: Auth }) => {
  const l = useLoad<InvoiceRow>(auth, (tok) => fetchMyInvoices(CFG!, tok));
  return (
    <Frame locale={locale} title={t(locale, "pro.finance.title")} state={l.state} retry={l.retry}>
      {l.items.map((i) => (
        <ListRow
          key={i.id}
          locale={locale}
          icon="coins"
          title={i.number}
          subtitle={`${t(locale, `sellerinvoices.status.${i.status}` as never)} — ${t(locale, "sellerinvoices.due")} ${date(locale, i.due_at)}`}
          trailing={money(locale, Number(i.total_cents))}
        />
      ))}
    </Frame>
  );
};

/** Onglets en mode démonstration (aucun serveur configuré) : données fictives du paquet domaine, bandeau « démonstration » affiché. */
export const ProDemo = ({
  locale,
  tab,
}: {
  locale: Locale;
  tab: "orders" | "products" | "finance";
}) => {
  if (tab === "orders")
    return (
      <Frame
        locale={locale}
        title={t(locale, "pro.orders.title")}
        state="ready"
        retry={() => undefined}
      >
        {DEMO_PRO.toPrepare.map((o) => (
          <View key={o.id} style={{ gap: 10, paddingVertical: 6 }}>
            <ListRow
              locale={locale}
              icon="box"
              title={`${o.id} — ${money(locale, o.totalCents)}`}
              subtitle={`${date(locale, o.createdAt)} — ${t(locale, `orders.status.${o.status}` as never)}`}
            />
            <OrderTimeline locale={locale} status={o.status} color="#B87500" />
          </View>
        ))}
      </Frame>
    );
  if (tab === "products")
    return (
      <Frame
        locale={locale}
        title={t(locale, "pro.products.title")}
        state="ready"
        retry={() => undefined}
      >
        {DEMO_PRODUCTS.map((p) => (
          <ListRow
            key={p.id}
            locale={locale}
            icon="box"
            title={locale === "ar" && p.name_ar ? p.name_ar : p.name_fr}
            subtitle={p.origin ?? undefined}
            trailing={p.priceCents == null ? undefined : money(locale, p.priceCents)}
          />
        ))}
      </Frame>
    );
  const inv = DEMO_PRO.invoice!;
  return (
    <Frame
      locale={locale}
      title={t(locale, "pro.finance.title")}
      state="ready"
      retry={() => undefined}
    >
      <ListRow
        locale={locale}
        icon="coins"
        title={inv.number}
        subtitle={`${t(locale, "pro.invoice.due")} ${date(locale, inv.dueAt)}`}
        trailing={money(locale, inv.totalCents)}
      />
    </Frame>
  );
};
