"use client";
import { useEffect, useState } from "react";

type Commune = { id: string; name_fr: string; name_ar: string | null };
type Wilaya = { code: string; name_fr: string; name_ar: string };

/** Wilaya puis commune dépendante (chargée à la demande) ; si le chargement échoue, saisie libre de la ville (validée côté base). */
export function AddressFields({
  locale,
  wilayas,
  labels,
}: {
  locale: "fr" | "ar";
  wilayas: Wilaya[];
  labels: { wilaya: string; commune: string; city: string; choose: string; loading: string };
}) {
  const [wilaya, setWilaya] = useState("");
  const [communes, setCommunes] = useState<Commune[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setCommunes(null);
    setFailed(false);
    if (!wilaya) return;
    let live = true;
    fetch(`/api/geo/communes?wilaya=${wilaya}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("communes"))))
      .then((rows: Commune[]) => live && setCommunes(rows))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [wilaya]);
  return (
    <>
      <label>
        {labels.wilaya}
        <select name="wilaya" required value={wilaya} onChange={(e) => setWilaya(e.target.value)}>
          <option value="">{labels.choose}</option>
          {wilayas.map((w) => (
            <option key={w.code} value={w.code}>
              {w.code} — {locale === "ar" ? w.name_ar : w.name_fr}
            </option>
          ))}
        </select>
      </label>
      {failed ? (
        <label>
          {labels.city}
          <input name="city" required maxLength={80} />
        </label>
      ) : (
        <label>
          {labels.commune}
          <select name="commune" required disabled={!communes}>
            <option value="">{wilaya && !communes ? labels.loading : labels.choose}</option>
            {(communes ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {locale === "ar" && c.name_ar ? c.name_ar : c.name_fr}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}
