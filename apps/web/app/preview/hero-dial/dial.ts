import type { PrivacyMode } from "@chartpatch/agent";

/** The three settings, from the least the model gets to the most. */
export interface Tier {
  mode: PrivacyMode;
  name: string;
  short: string;
  status: "Default" | "New";
  /** The poster's first line: what this setting keeps from the model. */
  never: string;
}

export const TIERS: readonly [Tier, Tier, Tier] = [
  {
    mode: "strict-zero-row",
    name: "Strict Zero-Row",
    short: "Zero-Row",
    status: "Default",
    never: "Your model will never see",
  },
  {
    mode: "pseudonymized-vault",
    name: "Pseudonymized Vault",
    short: "Vault",
    status: "New",
    never: "Your model will never meet",
  },
  {
    mode: "aggregated-only",
    name: "Aggregated Only",
    short: "Aggregated",
    status: "New",
    never: "Your model will never get",
  },
];

export const tierOf = (mode: PrivacyMode) => TIERS.find((t) => t.mode === mode)!;
export type { PrivacyMode };
