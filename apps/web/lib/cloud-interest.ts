/** What someone can ask for on /cloud. The form, the API, and the emails share this closed list. */
export const INTERESTS = [
  { id: "early-access", label: "Early access" },
  { id: "privacy-proxy", label: "Privacy proxy & vault" },
  { id: "evals", label: "Chart crime evals" },
  { id: "connectors", label: "Managed connectors" },
  { id: "founder-setup", label: "Founder setup" },
] as const;

export type Interest = (typeof INTERESTS)[number]["id"];

export const DEFAULT_INTEREST = "early-access" satisfies Interest;

export const isInterest = (value: unknown): value is Interest =>
  INTERESTS.some(({ id }) => id === value);

export const interestLabel = (interest: Interest): string =>
  INTERESTS.find(({ id }) => id === interest)!.label;
