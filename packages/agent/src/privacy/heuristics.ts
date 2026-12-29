import { type Field, isNumeric, isTemporal } from "@chartpatch/core";

/**
 * Direct personal/secret PII tokens: treated as PII regardless of field type or semantic role.
 */
const STRICT_PII_TOKENS: ReadonlySet<string> = new Set([
  "email",
  "emails",
  "phone",
  "phones",
  "telephone",
  "mobile",
  "cellphone",
  "ssn",
  "ssn4",
  "sin",
  "tin",
  "ein",
  "taxid",
  "passport",
  "dob",
  "birthdate",
  "birthday",
  "address",
  "street",
  "zipcode",
  "postal",
  "postcode",
  "ipv4",
  "ipv6",
  "creditcard",
  "iban",
  "swift",
  "routing",
  "password",
  "passwd",
  "secret",
  "apikey",
]);

/**
 * Multi-token strict PII phrases matched across adjacent or co-occurring field name tokens.
 */
const STRICT_PII_PAIRS: readonly (readonly [string, string])[] = [
  ["e", "mail"],
  ["tax", "id"],
  ["birth", "date"],
  ["date", "birth"],
  ["ip", "address"],
  ["mac", "address"],
  ["credit", "card"],
  ["card", "number"],
  ["bank", "account"],
  ["api", "key"],
  ["social", "security"],
  ["driver", "license"],
  ["drivers", "license"],
  ["zip", "code"],
  ["postal", "code"],
  ["phone", "number"],
  ["tel", "number"],
];

/**
 * Entity / person / account / organization identifier tokens:
 * - In `"pseudonymized-vault"`, triggers tokenization even on numeric dimensions (e.g., `customer_id`).
 * - In `"aggregated-only"`, triggers column stripping on non-measure fields (e.g., `customer`, `account`, `name`, `user`, `client`, `org`).
 */
const ENTITY_PII_TOKENS: ReadonlySet<string> = new Set([
  "customer",
  "customers",
  "account",
  "accounts",
  "name",
  "names",
  "firstname",
  "lastname",
  "fullname",
  "username",
  "user",
  "users",
  "client",
  "clients",
  "org",
  "orgs",
  "organization",
  "organizations",
  "company",
  "companies",
  "person",
  "people",
  "employee",
  "employees",
  "patient",
  "patients",
  "member",
  "members",
  "contact",
  "contacts",
  "subscriber",
  "subscribers",
  "owner",
  "assignee",
  "vendor",
  "supplier",
  "tenant",
  "tenants",
  "tel",
  "zip",
  "ip",
]);

const INLINE_EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const INLINE_SSN_RE = /\b\d{3}-\d{2}-\d{4}\b/g;

/** Split camelCase, snake_case, kebab-case, and whitespace-separated identifiers into lowercase tokens. */
export function splitFieldTokens(input: string): string[] {
  if (input.length === 0) return [];
  const normalized = input
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase();
  return normalized.split(/[^a-z0-9]+/).filter((token) => token.length > 0);
}

function fieldTokens(field: Field): string[] {
  return [...splitFieldTokens(field.id), ...splitFieldTokens(field.label)];
}

function hasPair(tokens: readonly string[], pair: readonly [string, string]): boolean {
  const [first, second] = pair;
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i] === first) {
      // Allow up to one filler word (e.g. "date_of_birth").
      if (tokens[i + 1] === second || tokens[i + 2] === second) return true;
    }
  }
  return false;
}

/** True when a field's `id` or `label` matches direct personal/secret PII heuristics. */
export function isStrictPiiField(field: Field): boolean {
  const tokens = fieldTokens(field);
  for (const token of tokens) {
    if (STRICT_PII_TOKENS.has(token)) return true;
  }
  return STRICT_PII_PAIRS.some((pair) => hasPair(tokens, pair));
}

/** True when a field's `id` or `label` matches entity/person/account/org PII heuristics. */
export function isEntityPiiField(field: Field): boolean {
  if (isStrictPiiField(field)) return true;
  const tokens = fieldTokens(field);
  for (const token of tokens) {
    if (ENTITY_PII_TOKENS.has(token)) return true;
  }
  return false;
}

/**
 * Numeric-capable personal secrets that remain blocked even if mistakenly tagged `role: "measure"`.
 */
const NUMERIC_SECRET_TOKENS: ReadonlySet<string> = new Set([
  "ssn",
  "ssn4",
  "sin",
  "tin",
  "ein",
  "taxid",
  "creditcard",
  "iban",
  "routing",
  "password",
  "passwd",
  "secret",
  "apikey",
]);

function isNumericSecretField(field: Field): boolean {
  const tokens = fieldTokens(field);
  for (const token of tokens) {
    if (NUMERIC_SECRET_TOKENS.has(token)) return true;
  }
  return (
    hasPair(tokens, ["social", "security"]) ||
    hasPair(tokens, ["credit", "card"]) ||
    hasPair(tokens, ["card", "number"]) ||
    hasPair(tokens, ["tax", "id"]) ||
    hasPair(tokens, ["bank", "account"]) ||
    hasPair(tokens, ["api", "key"])
  );
}

/**
 * Schema-driven decision for `"pseudonymized-vault"` mode:
 * - Explicit `sensitiveFields` always win (even over `preserveFields`).
 * - Explicit `preserveFields` skip tokenization otherwise.
 * - All `string` fields (categorical/entity dimensions and unknown-role text) are tokenized.
 * - Direct PII fields (e.g., `dob`, `ssn`, `phone`) are tokenized on non-measure fields (and
 *   numeric secrets like `ssn` or `credit_card` are tokenized even if tagged `role: "measure"`).
 * - Numeric/boolean dimensions matching entity/PII column heuristics (e.g., `customer_id`, `account_num`)
 *   are tokenized, while legitimate numeric measures (`emails_sent`, `customer_count`,
 *   `account_revenue`) stay numeric for magnitude normalization.
 */
export function shouldTokenizeField(
  field: Field,
  sensitiveFields: ReadonlySet<string>,
  preserveFields: ReadonlySet<string>,
): boolean {
  if (sensitiveFields.has(field.id)) return true;
  if (preserveFields.has(field.id)) return false;
  if (field.role === "measure" && isNumeric(field)) {
    return isNumericSecretField(field);
  }
  if (isStrictPiiField(field)) return true;
  if (field.type === "string") return true;
  if (isTemporal(field)) return false;
  if (field.role === "dimension" && isEntityPiiField(field)) return true;
  if (field.role === "unknown" && !isNumeric(field) && isEntityPiiField(field)) return true;
  return false;
}

/**
 * Schema-driven column stripping decision for `"aggregated-only"` mode:
 * - Drops any field in `sensitiveFields`.
 * - Drops any direct PII field (`email`, `phone`, `ssn`, `dob`, `address`, etc.) on non-measure
 *   fields, plus numeric secret identifiers (`ssn`, `credit_card`, `tax_id`, etc.) regardless of role.
 * - Drops any non-measure field matching entity/PII heuristics (`customer`, `account`, `name`,
 *   `user`, `client`, `org`, etc.), while retaining numeric aggregate measures such as
 *   `emails_sent`, `customer_count`, or `account_revenue` and non-PII dimensions such as `region`.
 */
export function shouldStripFieldInAggregatedMode(
  field: Field,
  sensitiveFields: ReadonlySet<string>,
): boolean {
  if (sensitiveFields.has(field.id)) return true;
  if (field.role === "measure" && isNumeric(field)) {
    return isNumericSecretField(field);
  }
  if (isStrictPiiField(field)) return true;
  return isEntityPiiField(field);
}

/**
 * Defense-in-depth cell redaction for retained string columns in `"aggregated-only"` mode:
 * replaces unmistakable inline email addresses or SSNs so unlabelled columns cannot leak them.
 */
export function redactInlinePii(value: string): string {
  return value.replace(INLINE_EMAIL_RE, "[redacted]").replace(INLINE_SSN_RE, "[redacted]");
}
