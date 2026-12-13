/** États d'écran obligatoires (docs/INTERFACES.md). */
export const VIEW_STATES = ["loading", "empty", "error", "offline", "forbidden", "ready"] as const;
export type ViewState = (typeof VIEW_STATES)[number];
