import { useEffect, useState } from "react";
import { View } from "react-native";
import {
  fetchMyInvoices,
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
import { type Auth, Card, ListRow, StateCard, Txt } from "@mentouji/ui-native";
import { CFG } from "../data";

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

export const ProOrders = ({ locale, auth }: { locale: Locale; auth: Auth }) => {
  const l = useLoad<OrderRow>(auth, (tok) => fetchMyOrders(CFG!, tok, fetch, 50));
  return (
    <Frame locale={locale} title={t(locale, "pro.orders.title")} state={l.state} retry={l.retry}>
      {l.items.map((o) => (
        <ListRow
          key={o.id}
          locale={locale}
          icon="box"
          title={money(locale, Number(o.total_cents))}
          subtitle={`${date(locale, o.created_at)} — ${t(locale, `orders.status.${o.status}` as never)}`}
        />
      ))}
    </Frame>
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
  return (
    <Frame locale={locale} title={t(locale, "pro.products.title")} state={l.state} retry={l.retry}>
      {l.items.map((p) => (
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
