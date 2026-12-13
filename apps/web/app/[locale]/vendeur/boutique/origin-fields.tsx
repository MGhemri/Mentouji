"use client";
import { useEffect, useState } from "react";

type Commune = { id: string; name_fr: string; name_ar: string | null };
type Wilaya = { code: string; name_fr: string; name_ar: string };

/**
 * Origine de la boutique : wilaya puis commune du référentiel. Le profil conserve le nom français officiel (texte),
 * ce qui reste compatible avec les profils déjà saisis ; une valeur ancienne hors référentiel est conservée telle quelle
 * dans la liste tant qu'on ne la change pas.
 */
export function OriginFields({
  locale,
  wilayas,
  initialWilaya,
  initialCommune,
  labels,
}: {
  locale: "fr" | "ar";
  wilayas: Wilaya[];
  initialWilaya: string;
  initialCommune: string;
  labels: { wilaya: string; commune: string; choose: string; loading: string };
}) {
  const [wilaya, setWilaya] = useState(initialWilaya);
  const [communes, setCommunes] = useState<Commune[] | null>(null);
  const [failed, setFailed] = useState(false);
  const code = wilayas.find((w) => w.name_fr === wilaya)?.code ?? "";
  useEffect(() => {
    setCommunes(null);
    setFailed(false);
    if (!code) return;
    let live = true;
    fetch(`/api/geo/communes?wilaya=${code}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("communes"))))
      .then((rows: Commune[]) => live && setCommunes(rows))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [code]);
  const legacyWilaya = initialWilaya && !wilayas.some((w) => w.name_fr === initialWilaya);
  return (
    <>
      <label>
        {labels.wilaya}
        <select name="wilaya" value={wilaya} onChange={(e) => setWilaya(e.target.value)}>
          <option value="">{labels.choose}</option>
          {legacyWilaya ? <option value={initialWilaya}>{initialWilaya}</option> : null}
          {wilayas.map((w) => (
            <option key={w.code} value={w.name_fr}>
              {w.code} — {locale === "ar" ? w.name_ar : w.name_fr}
            </option>
          ))}
        </select>
      </label>
      {failed ? (
        <label>
          {labels.commune}
          <input name="commune" maxLength={80} defaultValue={initialCommune} />
        </label>
      ) : (
        <label>
          {labels.commune}
          <select
            name="commune"
            defaultValue={initialCommune}
            key={code}
            disabled={!!code && !communes}
          >
            <option value="">{code && !communes ? labels.loading : labels.choose}</option>
            {initialCommune &&
            wilaya === initialWilaya &&
            !(communes ?? []).some((c) => c.name_fr === initialCommune) ? (
              <option value={initialCommune}>{initialCommune}</option>
            ) : null}
            {(communes ?? []).map((c) => (
              <option key={c.id} value={c.name_fr}>
                {locale === "ar" && c.name_ar ? c.name_ar : c.name_fr}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}
