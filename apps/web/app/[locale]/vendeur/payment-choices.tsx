import { t, type Locale } from "@mentouji/i18n";

export type Choices = { cod: boolean; card: boolean; baridimob: boolean };

/** Les trois cases de paiement du producteur (carte CIB/Edahabia = une seule case ; cartes simulées). */
export const PaymentChoices = ({
  locale,
  value,
  useStoreOption,
  useStore,
}: {
  locale: Locale;
  value: Choices;
  useStoreOption?: boolean;
  useStore?: boolean;
}) => (
  <fieldset>
    <legend>{t(locale, "sellerpay.choices")}</legend>
    {useStoreOption && (
      <label>
        <input type="checkbox" name="use_store" defaultChecked={useStore} />{" "}
        {t(locale, "sellerpay.usestore")}
      </label>
    )}
    <label>
      <input type="checkbox" name="cod" defaultChecked={value.cod} /> {t(locale, "pay.method.cod")}
    </label>
    <label>
      <input type="checkbox" name="card" defaultChecked={value.card} />{" "}
      {t(locale, "sellerpay.card")}
    </label>
    <label>
      <input type="checkbox" name="baridimob" defaultChecked={value.baridimob} />{" "}
      {t(locale, "sellerpay.baridimob")}
    </label>
    <small>{t(locale, "sellerpay.atleast")}</small>
  </fieldset>
);

/** Lit les cases cochées d'un formulaire. */
export const readChoices = (formData: FormData): Choices & { useStore: boolean } => ({
  cod: formData.get("cod") === "on",
  card: formData.get("card") === "on",
  baridimob: formData.get("baridimob") === "on",
  useStore: formData.get("use_store") === "on",
});

/** Transforme des lignes (method, enabled) en trois cases. */
export const toChoices = (rows: { method: string; enabled: boolean }[]): Choices => {
  const on = (m: string) => rows.some((r) => r.method === m && r.enabled);
  return {
    cod: on("cod"),
    card: on("card_cib") && on("card_edahabia"),
    baridimob: on("baridimob"),
  };
};
