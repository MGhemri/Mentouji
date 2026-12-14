import { useRef, useState } from "react";
import { View } from "react-native";
import { accountErase } from "@mentouji/domain";
import { type Locale, t } from "@mentouji/i18n";
import { PrimaryButton } from "./index";
import { Card, Txt } from "./kit";
import type { Auth } from "./session";

type Cfg = { url: string; anonKey: string } | null;
type Outcome = "blocked" | "error" | null;

/**
 * Suppression de compte (exigence Google Play et App Store) : bouton, puis confirmation explicite, puis appel de
 * `account_erase` (la base n'efface que le compte de l'appelant) et déconnexion locale.
 */
export const DeleteAccount = ({ locale, auth, cfg }: { locale: Locale; auth: Auth; cfg: Cfg }) => {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const running = useRef(false);
  if (!cfg || !auth.session) return null;

  const erase = async () => {
    // une seule demande à la fois : un second appui pendant la requête est ignoré
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setOutcome(null);
    try {
      const token = await auth.token();
      const r = token ? await accountErase(cfg, token) : null;
      if (r?.ok) {
        await auth.logout();
        return;
      }
      setOutcome(r && !r.ok && r.reason === "refused" ? "blocked" : "error");
      setConfirming(false);
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 8 }}>
      {outcome ? (
        <Txt locale={locale} size={13} color="#9B2C2C">
          {t(locale, outcome === "blocked" ? "account.delete.blocked" : "account.delete.error")}
        </Txt>
      ) : null}
      {confirming ? (
        <Card style={{ gap: 8 }}>
          <Txt locale={locale} size={13}>
            {t(locale, "account.delete.warning")}
          </Txt>
          <PrimaryButton
            locale={locale}
            label={t(locale, "account.delete.confirm")}
            disabled={busy}
            onPress={() => void erase()}
          />
          <PrimaryButton
            locale={locale}
            label={t(locale, "account.delete.cancel")}
            disabled={busy}
            onPress={() => setConfirming(false)}
          />
        </Card>
      ) : (
        <PrimaryButton
          locale={locale}
          label={t(locale, "account.delete")}
          onPress={() => {
            setOutcome(null);
            setConfirming(true);
          }}
        />
      )}
    </View>
  );
};
