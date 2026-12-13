import { useEffect, useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import {
  fetchMyTickets,
  fetchOrderProducts,
  fetchTicketMessages,
  reviewSubmit,
  ticketClose,
  ticketOpen,
  ticketReply,
  validateReview,
  validateTicket,
  type OrderProduct,
  type TicketMessage,
  type TicketRow,
} from "@mentouji/domain";
import { intlLocale, type Locale, t } from "@mentouji/i18n";
import { Card, PrimaryButton, Txt, type Auth } from "@mentouji/ui-native";
import { CFG } from "../data";

const input = (locale: Locale) => ({
  borderWidth: 1,
  borderColor: "#B7AB97",
  borderRadius: 10,
  padding: 10,
  minHeight: 48,
  textAlign: locale === "ar" ? ("right" as const) : ("left" as const),
});

/** Avis vérifié sur une commande livrée : un avis par produit, règles (acheteur, livraison, unicité) appliquées par la base. */
export const OrderReview = ({
  locale,
  auth,
  orderId,
}: {
  locale: Locale;
  auth: Auth;
  orderId: string;
}) => {
  const [open, setOpen] = useState(false);
  const [products, setProducts] = useState<OrderProduct[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [rating, setRating] = useState<Record<string, number>>({});
  const [body, setBody] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open || products || !CFG) return;
    void (async () => {
      const tok = await auth.token();
      const r = tok ? await fetchOrderProducts(CFG!, tok, orderId) : null;
      // un échec n'est pas un résultat vide : il reste réessayable
      if (r === null) setFailed(true);
      else {
        setFailed(false);
        setProducts(r);
      }
    })();
  }, [open, products, orderId, tries]);
  const send = async (p: OrderProduct) => {
    const bad = validateReview(rating[p.productId] ?? 0, body[p.productId] ?? "");
    if (bad) return setMsg({ ...msg, [p.productId]: `mrev.invalid.${bad}` });
    const tok = await auth.token();
    const r = tok
      ? await reviewSubmit(CFG!, tok, {
          productId: p.productId,
          orderId,
          rating: rating[p.productId]!,
          body: body[p.productId]!,
        })
      : ({ ok: false, reason: "auth" } as const);
    setMsg({
      ...msg,
      [p.productId]: r.ok ? "mrev.sent" : r.reason === "offline" ? "mrev.offline" : "mrev.refused",
    });
  };
  return (
    <View style={{ gap: 8 }}>
      <PrimaryButton
        locale={locale}
        label={t(locale, "mrev.leave")}
        onPress={() => setOpen((v) => !v)}
      />
      {open && failed ? (
        <>
          <Txt locale={locale} color="#A52D32">
            {t(locale, "mrev.offline")}
          </Txt>
          <PrimaryButton
            locale={locale}
            label={t(locale, "action.retry")}
            onPress={() => {
              setFailed(false);
              setTries((x) => x + 1);
            }}
          />
        </>
      ) : null}
      {open && products?.length === 0 ? <Txt locale={locale}>{t(locale, "mrev.none")}</Txt> : null}
      {open
        ? (products ?? []).map((p) => (
            <Card key={p.productId} style={{ gap: 8 }}>
              <Txt locale={locale} bold>
                {p.name}
              </Txt>
              <Txt locale={locale}>{t(locale, "mrev.rating")}</Txt>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Pressable
                    key={n}
                    accessibilityRole="button"
                    accessibilityLabel={`${n}`}
                    accessibilityState={{ selected: rating[p.productId] === n }}
                    onPress={() => setRating({ ...rating, [p.productId]: n })}
                    style={{
                      minWidth: 44,
                      minHeight: 44,
                      alignItems: "center",
                      justifyContent: "center",
                      borderRadius: 22,
                      borderWidth: 1,
                      borderColor: "#397D24",
                      backgroundColor: rating[p.productId] === n ? "#397D24" : "transparent",
                    }}
                  >
                    <Txt
                      locale={locale}
                      color={rating[p.productId] === n ? "#FFFFFF" : "#397D24"}
                      bold
                    >
                      {String(n)}
                    </Txt>
                  </Pressable>
                ))}
              </View>
              <TextInput
                accessibilityLabel={t(locale, "mrev.body")}
                placeholder={t(locale, "mrev.body")}
                multiline
                maxLength={1500}
                value={body[p.productId] ?? ""}
                onChangeText={(v) => setBody({ ...body, [p.productId]: v })}
                style={{ ...input(locale), minHeight: 80 }}
              />
              {msg[p.productId] ? (
                <Txt
                  locale={locale}
                  color={msg[p.productId] === "mrev.sent" ? "#397D24" : "#A52D32"}
                >
                  {t(locale, msg[p.productId] as never)}
                </Txt>
              ) : null}
              <PrimaryButton
                locale={locale}
                label={t(locale, "mrev.send")}
                onPress={() => void send(p)}
              />
            </Card>
          ))
        : null}
    </View>
  );
};

const STATUS = { open: "mtik.open", pending: "mtik.pending", closed: "mtik.closed" } as const;

/** Demandes d'aide de l'acheteur connecté : ouverture, fil de messages, réponse, clôture. Droits et bornes appliqués par la base. */
export const MyTickets = ({ locale, auth }: { locale: Locale; auth: Auth }) => {
  // undefined = chargement, null = échec (réessayable), tableau = résultat
  const [rows, setRows] = useState<TicketRow[] | null | undefined>(undefined);
  const [n, setN] = useState(0);
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  // rows === null : lecture du fil échouée (réessayable), distincte d'un fil vide
  const [thread, setThread] = useState<{ id: string; rows: TicketMessage[] | null } | null>(null);
  const threadReq = useRef(0);
  // brouillons de réponse PAR demande : un brouillon ne suit jamais un changement de demande
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const listReq = useRef(0);
  useEffect(() => {
    if (!CFG || !auth.session) return;
    const req = ++listReq.current;
    void (async () => {
      const tok = await auth.token();
      const next = tok ? await fetchMyTickets(CFG!, tok, auth.session!.userId) : null;
      // seule la dernière requête de liste met à jour l'écran : une réponse plus ancienne ne l'écrase jamais
      if (req === listReq.current) setRows(next);
    })();
  }, [auth.session, n]);
  useEffect(() => {
    const req = ++threadReq.current;
    if (!CFG || !openId) return setThread(null);
    void (async () => {
      const tok = await auth.token();
      const rows = tok ? await fetchTicketMessages(CFG!, tok, openId) : null;
      // une réponse arrivée après un changement de demande ne remplace jamais le fil affiché
      if (req === threadReq.current) setThread({ id: openId, rows });
    })();
  }, [openId, n]);
  // un second appui pendant l'envoi ne crée jamais une deuxième demande
  const creating = useRef(false);
  const create = async () => {
    if (creating.current) return;
    const bad = validateTicket(subject, text);
    if (bad) return setMsg(bad === "subject" ? "mtik.invalid.subject" : "mtik.invalid.body");
    creating.current = true;
    const sentSubject = subject;
    const sentText = text;
    try {
      const tok = await auth.token();
      const r = tok
        ? await ticketOpen(CFG!, tok, { subject: sentSubject, body: sentText })
        : { ok: false };
      setMsg(r.ok ? "mtik.sent" : "mtik.error");
      if (r.ok) {
        // seuls les champs encore identiques au message envoyé sont vidés : une modification en cours d'envoi est conservée
        setSubject((v) => (v === sentSubject ? "" : v));
        setText((v) => (v === sentText ? "" : v));
        setN((x) => x + 1);
      }
    } finally {
      creating.current = false;
    }
  };
  // une réponse en cours d'envoi pour une demande n'est jamais renvoyée par un second appui
  const replying = useRef(new Set<string>());
  const answer = async (id: string) => {
    if (replying.current.has(id)) return;
    const draft = drafts[id] ?? "";
    if (draft.trim().length < 1 || draft.length > 3000) return setMsg("mtik.invalid.body");
    replying.current.add(id);
    try {
      const tok = await auth.token();
      const r = tok ? await ticketReply(CFG!, tok, id, draft) : { ok: false };
      setMsg(r.ok ? "" : "mtik.error");
      if (r.ok) {
        // seul le brouillon de la demande envoyée est effacé, et seulement s'il n'a pas été modifié depuis
        setDrafts((d) => (d[id] === draft ? { ...d, [id]: "" } : d));
        setN((x) => x + 1);
      }
    } finally {
      replying.current.delete(id);
    }
  };
  const close = async (id: string) => {
    const tok = await auth.token();
    const r = tok ? await ticketClose(CFG!, tok, id) : { ok: false };
    setMsg(r.ok ? "" : "mtik.error");
    if (r.ok) setN((x) => x + 1);
  };
  if (!CFG || !auth.session) return null;
  return (
    <View style={{ gap: 10 }}>
      <Txt locale={locale} size={18} bold serif>
        {t(locale, "mtik.title")}
      </Txt>
      <Card style={{ gap: 8 }}>
        <Txt locale={locale} bold>
          {t(locale, "mtik.new")}
        </Txt>
        <TextInput
          accessibilityLabel={t(locale, "mtik.subject")}
          placeholder={t(locale, "mtik.subject")}
          maxLength={150}
          value={subject}
          onChangeText={setSubject}
          style={input(locale)}
        />
        <TextInput
          accessibilityLabel={t(locale, "mtik.body")}
          placeholder={t(locale, "mtik.body")}
          multiline
          maxLength={3000}
          value={text}
          onChangeText={setText}
          style={{ ...input(locale), minHeight: 80 }}
        />
        <PrimaryButton
          locale={locale}
          label={t(locale, "mtik.send")}
          onPress={() => void create()}
        />
      </Card>
      {msg ? (
        <Txt locale={locale} color={msg === "mtik.sent" ? "#397D24" : "#A52D32"}>
          {t(locale, msg as never)}
        </Txt>
      ) : null}
      {rows === null ? (
        <>
          <Txt locale={locale} color="#A52D32">
            {t(locale, "mrev.offline")}
          </Txt>
          <PrimaryButton
            locale={locale}
            label={t(locale, "action.retry")}
            onPress={() => setN((x) => x + 1)}
          />
        </>
      ) : null}
      {rows?.length === 0 ? <Txt locale={locale}>{t(locale, "mtik.empty")}</Txt> : null}
      {(rows ?? []).map((r) => (
        <Card key={r.id} style={{ gap: 6 }}>
          <Txt locale={locale} bold>
            {r.subject}
          </Txt>
          <Txt locale={locale}>
            {`${t(locale, STATUS[r.status])} — ${new Intl.DateTimeFormat(intlLocale(locale)).format(new Date(r.updated_at))}`}
          </Txt>
          <PrimaryButton
            locale={locale}
            label={t(locale, openId === r.id ? "mtik.hide" : "mtik.show")}
            onPress={() => setOpenId(openId === r.id ? null : r.id)}
          />
          {openId === r.id ? (
            <View style={{ gap: 6 }}>
              {thread?.id === r.id && thread.rows === null ? (
                <>
                  <Txt locale={locale} color="#A52D32">
                    {t(locale, "mrev.offline")}
                  </Txt>
                  <PrimaryButton
                    locale={locale}
                    label={t(locale, "action.retry")}
                    onPress={() => setN((x) => x + 1)}
                  />
                </>
              ) : null}
              {(thread?.id === r.id ? (thread.rows ?? []) : []).map((m) => (
                <Txt key={m.id} locale={locale}>
                  {`${t(locale, m.staff ? "mtik.staff" : "mtik.you")} : ${m.body}`}
                </Txt>
              ))}
              {r.status !== "closed" && thread?.id === r.id && thread.rows !== null ? (
                <>
                  <TextInput
                    accessibilityLabel={t(locale, "mtik.reply")}
                    placeholder={t(locale, "mtik.reply")}
                    multiline
                    maxLength={3000}
                    value={drafts[r.id] ?? ""}
                    onChangeText={(v) => setDrafts((d) => ({ ...d, [r.id]: v }))}
                    style={{ ...input(locale), minHeight: 64 }}
                  />
                  <PrimaryButton
                    locale={locale}
                    label={t(locale, "mtik.reply")}
                    onPress={() => void answer(r.id)}
                  />
                  <PrimaryButton
                    locale={locale}
                    label={t(locale, "mtik.close")}
                    onPress={() => void close(r.id)}
                  />
                </>
              ) : null}
            </View>
          ) : null}
        </Card>
      ))}
    </View>
  );
};
