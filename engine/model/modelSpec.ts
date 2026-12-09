// The model spec: the one entry in the code that describes the model of Auto mode's model stage
// (docs/designs/model-stage.md, Technical Plan, sections 3 and 4). Data only. A new export that
// the same adapter can run is a change to this file and nothing else.
import type { MarkType } from "./markTypes";

/** A kind's id is the id of its mark type: what settings store for its switch and what `load` carries. */
export type KindId = MarkType;

/** What the user sees: a group of labels with one name, one mark type, one threshold and one switch. */
export interface ModelKind {
  readonly id: KindId;
  readonly name: string;
  readonly labels: readonly string[];
  /** The score, from 0 to 1, a finding of this kind needs before it is shown. */
  readonly threshold: number;
  readonly onByDefault: boolean;
}

/** A piece of a model file, at most 8 MB. */
export interface ModelPiece {
  readonly size: number;
  readonly sha256: string;
}

/** A file of the model, as `tools/model/publish.py` prints it. `sha256` is the whole file's and names the folder its pieces are stored in. */
export interface ModelFile {
  readonly name: "model.onnx" | "tokenizer.json" | "tokenizer_config.json";
  readonly size: number;
  readonly sha256: string;
  readonly pieces: readonly ModelPiece[];
}

export interface ModelSpec {
  readonly id: string;
  /** The revision of the authors' weights the model was exported from. */
  readonly revision: string;
  readonly adapter: "gliner2";
  /** The address the pieces are fetched from. */
  readonly base: string;
  readonly files: readonly ModelFile[];
  /** How long a piece may receive nothing before the download fails. */
  readonly stallSeconds: number;
  /** The labels asked, in the order they are asked, which changes the prompt. */
  readonly labels: readonly string[];
  readonly kinds: readonly ModelKind[];
  /** The kind whose neighbouring parts are joined, and the labels shown only when joined. */
  readonly join: { readonly kind: KindId; readonly onlyJoined: readonly string[] };
  /** A finding with a score of this or more is strong. */
  readonly strongFrom: number;
  /** The tokens of a window, the label list included. */
  readonly windowTokens: number;
  /** A made-up text and the spans the adapter must return for it. */
  readonly selfTest: { readonly text: string; readonly spans: readonly { readonly label: string; readonly start: number; readonly end: number }[] };
}

// `LABELS` of `tools/model/library.py`, in that order: the order changes the prompt, and the
// parity references are made with it.
const labels = [
  "person", "full_name", "first_name", "middle_name", "last_name",
  "date_of_birth",
  "email",
  "phone_number",
  "address", "street_address", "city", "state_or_region", "postal_code", "country",
  "government_id", "national_id_number", "tax_id", "tax_number",
  "passport_number",
  "drivers_license_number", "license_number",
  "bank_account", "account_number", "iban",
  "routing_number",
  "payment_card", "card_number", "card_expiry", "card_cvv",
  "username", "account_id", "sensitive_account_id",
  "ip_address",
  "password", "secret", "api_key", "access_token", "recovery_code",
  "sensitive_date", "document_date", "expiration_date", "transaction_date",
  "company",
] as const;

// Each kind's labels, and the join's, are typed from the labels asked, so a label renamed in one
// list and not the other fails the typecheck. The labels for secrets and dates are asked and never
// shown: no kind holds them.
const kinds = [
  { id: "person", name: "Person", labels: ["person", "full_name", "first_name", "middle_name", "last_name"], threshold: 0.5, onByDefault: true },
  { id: "address", name: "Address", labels: ["address", "street_address", "city", "state_or_region", "postal_code", "country"], threshold: 0.5, onByDefault: true },
  { id: "company", name: "Company", labels: ["company"], threshold: 0.9, onByDefault: true },
  { id: "tax-id", name: "Tax ID", labels: ["tax_id", "tax_number"], threshold: 0.8, onByDefault: true },
  { id: "government-id", name: "Government ID", labels: ["government_id", "national_id_number"], threshold: 0.9, onByDefault: false },
  { id: "passport", name: "Passport", labels: ["passport_number"], threshold: 0.9, onByDefault: false },
  // The model does not say what kind of licence it found.
  { id: "driving-licence", name: "Driving Licence", labels: ["drivers_license_number", "license_number"], threshold: 0.9, onByDefault: false },
  { id: "financial-account", name: "Bank account", labels: ["bank_account", "account_number", "iban", "routing_number"], threshold: 0.9, onByDefault: false },
  { id: "payment-card", name: "Payment card", labels: ["payment_card", "card_number", "card_expiry", "card_cvv"], threshold: 0.9, onByDefault: false },
  { id: "date-of-birth", name: "Date of birth", labels: ["date_of_birth"], threshold: 0.9, onByDefault: false },
  { id: "email", name: "Email", labels: ["email"], threshold: 0.9, onByDefault: false },
  { id: "phone", name: "Phone", labels: ["phone_number"], threshold: 0.6, onByDefault: false },
  { id: "ip-address", name: "IP address", labels: ["ip_address"], threshold: 0.9, onByDefault: false },
  { id: "account-id", name: "Account ID", labels: ["username", "account_id", "sensitive_account_id"], threshold: 0.7, onByDefault: false },
] satisfies readonly (ModelKind & { readonly labels: readonly (typeof labels)[number][] })[];

/**
 * GLiNER2-PII (`fastino/gliner2-privacy-filter-PII-multi`). `files` and `selfTest` are filled from
 * a run of `tools/model/publish.py` and `reference.py`.
 */
export const modelSpec: ModelSpec = {
  id: "gliner2-pii",
  revision: "1cb4166094dc58fa8d836429f060d6c95f62b495",
  adapter: "gliner2",
  base: "/models/",
  files: [],
  stallSeconds: 60,
  labels,
  kinds,
  join: { kind: "address", onlyJoined: ["country"] satisfies (typeof labels)[number][] },
  strongFrom: 0.9,
  windowTokens: 2048,
  selfTest: { text: "", spans: [] },
};
