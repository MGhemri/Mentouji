import { useEffect, useState } from "react";
import { Linking, View } from "react-native";
import {
  fetchCart,
  fetchMyOrders,
  formatDinar,
  orderCancel,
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
  SoonNote,
  StateCard,
  Txt,
} from "@mentouji/ui-native";
import { CFG, WEB_URL } from "../data";

const money = (locale: Locale, cents: number) =>
  formatDinar(toCentimes(String(cents)), intlLocale(locale));

export const Cart = ({ locale, auth, demo }: { locale: Locale; auth: Auth; demo: boolean }) => {
  const [state, setState] = useState<ViewState>("loading");
  const [lines, setLines] = useState<CartLine[]>([]);
  useEffect(() => {
    if (!CFG || !auth.session) return;
    void (async () => {
      const tok = await auth.token();
      if (!tok) return setState("forbidden");
      const r = await fetchCart(CFG, tok);
      setLines(r.items);
      setState(r.state);
    })();
  }, [auth.session]);
  if (demo) return <Txt locale={locale}>{t(locale, "cart.empty")}</Txt>;
  if (!auth.session) return <LoginForm locale={locale} auth={auth} />;
  const total = lines.reduce((s, l) => s + l.priceCents * l.quantity, 0);
  return (
    <View style={{ gap: 12 }}>
      <Txt locale={locale} size={22} bold serif>
        {t(locale, "cart.title")}
      </Txt>
      {state === "ready" ? (
        <Card style={{ gap: 6 }}>
          {lines.map((l) => (
            <ListRow
              key={l.skuId}
              locale={locale}
              icon="cart"
              title={l.name}
              subtitle={`× ${l.quantity}`}
              trailing={money(locale, l.priceCents * l.quantity)}
            />
          ))}
          <Txt locale={locale} bold>
            {`${t(locale, "cart.total")} : ${money(locale, total)}`}
          </Txt>
          <Txt locale={locale} size={12} color="#596047">
            {t(locale, "product.delivery.unknown")}
          </Txt>
        </Card>
      ) : state === "empty" ? (
        <Txt locale={locale}>{t(locale, "cart.empty")}</Txt>
      ) : (
        <StateCard state={state} locale={locale} onRetry={() => setState("loading")} />
      )}
      <SoonNote locale={locale} text={t(locale, "cart.note")} />
    </View>
  );
};

export const Orders = ({ locale, auth, demo }: { locale: Locale; auth: Auth; demo: boolean }) => {
  const [state, setState] = useState<ViewState>("loading");
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [n, setN] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!CFG || !auth.session) return;
    void (async () => {
      const tok = await auth.token();
      if (!tok) return setState("forbidden");
      const r = await fetchMyOrders(CFG, tok);
      setRows(r.items);
      setState(r.state);
    })();
  }, [auth.session, n]);
  // Annulation d'une commande en attente de preuve de paiement (statuts annulables décidés par la base).
  const cancel = async (id: string) => {
    const tok = await auth.token();
    const r = tok ? await orderCancel(CFG!, tok, id, "") : { ok: false };
    setFailed(!r.ok);
    if (r.ok) setN((x) => x + 1);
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
        <StateCard state={state} locale={locale} onRetry={() => setState("loading")} />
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
    {!demo && !auth.session ? <LoginForm locale={locale} auth={auth} /> : null}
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
