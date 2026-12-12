import { View } from "react-native";
import { formatDinar, toCentimes, type ProDashboard } from "@mentouji/domain";
import { intlLocale, type Locale, t } from "@mentouji/i18n";
import {
  Card,
  Landscape,
  ListRow,
  QuickAction,
  SectionHeader,
  StatTile,
  Txt,
} from "@mentouji/ui-native";

const money = (locale: Locale, cents: number) =>
  formatDinar(toCentimes(String(cents)), intlLocale(locale));

/** Tableau de bord Pro (planche Pro) : salutation, chiffres réels du compte, commandes en attente, alertes de stock, accès rapides. */
export const Dashboard = ({
  locale,
  data,
  storeName,
  onTab,
}: {
  locale: Locale;
  data: ProDashboard;
  storeName: string;
  onTab: (id: string) => void;
}) => (
  <View style={{ gap: 16 }}>
    <Card style={{ padding: 0, overflow: "hidden" }}>
      <View style={{ height: 80 }}>
        <Landscape height={80} />
      </View>
      <View style={{ padding: 12, gap: 2 }}>
        <Txt locale={locale} size={13} color="#596047">
          {t(locale, "pro.greeting")},
        </Txt>
        <Txt locale={locale} size={18} bold serif>
          {storeName}
        </Txt>
        <Txt locale={locale} size={12} color="#596047">
          {t(locale, "pro.role")}
        </Txt>
      </View>
    </Card>
    <SectionHeader locale={locale} title={t(locale, "pro.dashboard")} />
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
      <StatTile
        locale={locale}
        icon="bag"
        tint="#E7EEDC"
        label={t(locale, "pro.stat.orders")}
        value={String(data.ordersTotal)}
      />
      <StatTile
        locale={locale}
        icon="box"
        tint="#FBE9DC"
        label={t(locale, "pro.stat.toprepare")}
        value={String(data.toPrepare.length)}
      />
      <StatTile
        locale={locale}
        icon="coins"
        tint="#E7EEDC"
        label={t(locale, "pro.stat.delivered")}
        value={money(locale, data.deliveredCents)}
      />
      <StatTile
        locale={locale}
        icon="alert"
        tint="#FBE9DC"
        label={t(locale, "pro.stat.stock")}
        value={String(data.lowStock.length)}
      />
      <StatTile
        locale={locale}
        icon="coins"
        tint="#FBE9DC"
        label={t(locale, "pro.stat.awaiting")}
        value={String(data.awaitingPayment)}
      />
      <StatTile
        locale={locale}
        icon="truck"
        tint="#FBE9DC"
        label={t(locale, "pro.stat.refused")}
        value={String(data.refused)}
      />
    </View>
    <SectionHeader
      locale={locale}
      title={t(locale, "pro.invoice.title")}
      action={t(locale, "common.seeall")}
      onAction={() => onTab("finance")}
    />
    <Card>
      {data.invoice ? (
        <ListRow
          locale={locale}
          icon="file"
          title={data.invoice.number}
          subtitle={`${t(locale, "pro.invoice.due")} ${new Intl.DateTimeFormat(intlLocale(locale)).format(new Date(data.invoice.dueAt))}`}
          trailing={money(locale, data.invoice.totalCents)}
          onPress={() => onTab("finance")}
        />
      ) : (
        <Txt locale={locale}>{t(locale, "pro.invoice.none")}</Txt>
      )}
    </Card>
    <SectionHeader
      locale={locale}
      title={t(locale, "pro.pending")}
      action={t(locale, "common.seeall")}
      onAction={() => onTab("orders")}
    />
    <Card>
      {data.toPrepare.length === 0 ? (
        <Txt locale={locale}>{t(locale, "pro.pending.empty")}</Txt>
      ) : (
        data.toPrepare
          .slice(0, 3)
          .map((o) => (
            <ListRow
              key={o.id}
              locale={locale}
              icon="box"
              title={o.id.length > 12 ? o.id.slice(0, 8).toUpperCase() : o.id}
              subtitle={`${t(locale, `pro.status.${o.status}` as never)} · ${new Intl.DateTimeFormat(intlLocale(locale)).format(new Date(o.createdAt))}`}
              trailing={money(locale, o.totalCents)}
              onPress={() => onTab("orders")}
            />
          ))
      )}
    </Card>
    <SectionHeader locale={locale} title={t(locale, "pro.stock.alerts")} />
    <Card style={{ gap: 6 }}>
      {data.lowStock.length === 0 ? (
        <Txt locale={locale}>{t(locale, "pro.stock.empty")}</Txt>
      ) : (
        data.lowStock
          .slice(0, 4)
          .map((s) => (
            <ListRow
              key={s.skuId}
              locale={locale}
              icon="alert"
              title={s.name}
              subtitle={`${s.quantity} ${t(locale, "pro.stock.left")}`}
              trailing={s.perishable ? t(locale, "pro.stock.perishable") : ""}
              onPress={() => onTab("products")}
            />
          ))
      )}
    </Card>
    <SectionHeader locale={locale} title={t(locale, "pro.quick")} />
    <View style={{ flexDirection: "row", gap: 8 }}>
      <QuickAction
        locale={locale}
        icon="box"
        label={t(locale, "pro.quick.product")}
        onPress={() => onTab("products")}
      />
      <QuickAction
        locale={locale}
        icon="bag"
        label={t(locale, "pro.quick.orders")}
        onPress={() => onTab("orders")}
      />
      <QuickAction
        locale={locale}
        icon="coins"
        label={t(locale, "pro.quick.invoices")}
        onPress={() => onTab("finance")}
      />
    </View>
  </View>
);
