"use client";
import { useActionState } from "react";
import { enrollTotp, verifyTotp, type EnrollState } from "./actions";

type Labels = {
  start: string;
  secret: string;
  code: string;
  confirm: string;
  error: string;
};

// Inscription TOTP : le secret (et l'URI otpauth pour les applications qui l'acceptent) n'apparaît qu'ici, une seule fois.
export function MfaEnroll({ locale, labels }: { locale: string; labels: Labels }) {
  const [state, run, pending] = useActionState<EnrollState, FormData>(enrollTotp, {});
  return (
    <div style={{ display: "grid", gap: "var(--space-3)" }}>
      {state.error && <p role="alert">{labels.error}</p>}
      {!state.factorId && (
        <form action={run}>
          <input type="hidden" name="locale" value={locale} />
          <button type="submit" disabled={pending}>
            {labels.start}
          </button>
        </form>
      )}
      {state.factorId && (
        <>
          <p>
            {labels.secret} <code data-testid="mfa-secret">{state.secret}</code>
          </p>
          <p>
            <a href={state.uri}>otpauth</a>
          </p>
          <form action={verifyTotp} style={{ display: "grid", gap: "var(--space-3)" }}>
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="factor" value={state.factorId} />
            <label>
              {labels.code}
              <input name="code" inputMode="numeric" autoComplete="one-time-code" required />
            </label>
            <button type="submit">{labels.confirm}</button>
          </form>
        </>
      )}
    </div>
  );
}
