/**
 * Interfaces du moteur de configuration versionné (docs/CONFIGURATION.md).
 * E1 : contrats uniquement. Aucune valeur métier (taux, tarif, zone) n'est définie ici.
 */
export type RuleStatus = "draft" | "validated" | "active" | "retired";
export type RuleScope = "global" | "category" | "seller" | "b2c" | "b2b" | "contract" | "zone";

export type RuleVersion<TParams = Record<string, unknown>> = {
  ruleKey: string;
  version: number;
  scope: RuleScope;
  scopeRef: string | null;
  priority: number;
  validFrom: string; // ISO UTC
  validTo: string | null;
  status: RuleStatus;
  params: TParams;
  authorId: string;
  reason: string;
};

export type SimulationResult = { ok: boolean; conflicts: string[]; preview: unknown };

export interface RuleRepository {
  /** Règle effective à un instant donné; priorité déterministe, conflit de même priorité refusé. */
  resolve(ruleKey: string, at: Date, context: Record<string, string>): Promise<RuleVersion | null>;
  simulate(candidate: Omit<RuleVersion, "version" | "status">): Promise<SimulationResult>;
  publish(ruleKey: string, version: number, approverId: string): Promise<void>;
  /** Un rollback est une nouvelle version, jamais une réécriture. */
  rollback(ruleKey: string, toVersion: number, reason: string): Promise<RuleVersion>;
}

/** Flags serveur, défaut sûr = désactivé. */
export interface FeatureFlags {
  isEnabled(flag: string, context?: Record<string, string>): Promise<boolean>;
}
