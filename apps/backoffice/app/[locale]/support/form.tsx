"use client";
import { useActionState } from "react";
import { lookup, type SupportState } from "./actions";

type Labels = {
  order: string;
  reason: string;
  submit: string;
  error: string;
  address: string;
  items: string;
};

/** Formulaire de consultation support : le résultat n'est affiché qu'après le motif, jamais dans l'URL. */
export const SupportForm = ({ locale, labels }: { locale: string; labels: Labels }) => {
  const [state, action, pending] = useActionState<SupportState, FormData>(lookup, {
    status: "idle",
  });
  const order = state.status === "ok" ? state.order : null;
  const items = (order?.items as Record<string, unknown>[] | undefined) ?? [];
  return (
    <>
      <form action={action} style={{ display: "grid", gap: "var(--space-2)" }}>
        <input type="hidden" name="locale" value={locale} />
        <input name="order" required placeholder={labels.order} aria-label={labels.order} />
        <input name="reason" required placeholder={labels.reason} aria-label={labels.reason} />
        <button type="submit" disabled={pending}>
          {labels.submit}
        </button>
      </form>
      {state.status === "error" && <p role="alert">{labels.error}</p>}
      {order && (
        <section data-testid="support-order">
          <p>
            {String(order.id)} — {String(order.status)}
          </p>
          <h2 className="mj-title">{labels.address}</h2>
          <pre>{JSON.stringify(order.address ?? null, null, 2)}</pre>
          <h2 className="mj-title">{labels.items}</h2>
          <ul>
            {items.map((i, n) => (
              <li key={n}>
                {String(i.product_name)} × {String(i.quantity)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
};
