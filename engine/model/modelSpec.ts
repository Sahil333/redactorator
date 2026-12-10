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
  files: [
    {
      name: "model.onnx",
      size: 649271979,
      sha256: "d95435f64a5167a748f06c1a04faef1a771ec752178571d378d9515bfbe9b990",
      pieces: [
        { size: 8000000, sha256: "b97cc176291eb3f6e9b4f4eb80281cb60206e209619cbf347fae78d1a6e731c4" },
        { size: 8000000, sha256: "0a85457715ce646037bf4877a6931c0f559bf6f2e39cf5fc4d5418d93b528a92" },
        { size: 8000000, sha256: "26b1ce0a2372f87bfe65e490227ccfd601bbe6886c0b326d6b13aaa381ce39a3" },
        { size: 8000000, sha256: "f592677866ed46dc8c83f91cd646e08dded6daac6d9f662031230f3820ad11d1" },
        { size: 8000000, sha256: "3d01a9c7bb052ff596304d1b42a36f0957a48ab89e62597cbe97c7c0c8c3abee" },
        { size: 8000000, sha256: "898947c0c55cdbc4aa9a185161c8cd297b29e9b352972175055cd6ab12ff68b9" },
        { size: 8000000, sha256: "f1e8d52f2edbe20cca05aef4c5967d029c3359a0de9e7eea9cf40970ff7d9571" },
        { size: 8000000, sha256: "e9b14a0be4cde67db8101e6db1c497a9ae9ac8e0f3a60082998b03d26ac49f98" },
        { size: 8000000, sha256: "2836b818952f3a64cb610185901fd75150dc8c83d53338fd1ba846d9633835d2" },
        { size: 8000000, sha256: "9ce1a5c8432af755476c338b1f125f3c7a1994a2315b69e04027420068eba48f" },
        { size: 8000000, sha256: "3986d7d570aaeafbe1c8d42ec1b2e123e7430bf21c8308e24d0e640d42065f36" },
        { size: 8000000, sha256: "c518c0be3d73aa0cf1e91d18f10f854da2898639002cef36fd1b229c9f688bcd" },
        { size: 8000000, sha256: "9e14bf969f2c94c1a3eedcd0ac04d714e312190e6d5d049544f7ce17af24cd79" },
        { size: 8000000, sha256: "bf5f0dbd4f62adc7471b082ce4a40a46b704f40378ec9de9b1c9f1ce9d57333a" },
        { size: 8000000, sha256: "f99db7a582dd55ad55315b5f72a99b2a4984c3d68c20bf4ff7bdfcbaef48ff41" },
        { size: 8000000, sha256: "dfc497b62da8992a15cc3e097083325e911ea4ae1951dff59d47f7ea50d43348" },
        { size: 8000000, sha256: "028c7c46cc0161e8c8e93a7dc2a5a76342e3ed24f49878f703a05644937a16a2" },
        { size: 8000000, sha256: "280a76adbb65e8791516aba084da8b71cf3fc1eba9d16f595f0550b22dc56e6d" },
        { size: 8000000, sha256: "6ed4e9932a60460cad24a3fc1bd5b32dac29d8f37d351fd2567255714ffc8430" },
        { size: 8000000, sha256: "3adad39f61cea5be72e0ff07a335a3dae7e0906d7b6d4bb4b682c858b4002233" },
        { size: 8000000, sha256: "fc545ef862147f201ecc730a9215bd6cbb3811728162fc055e368fe2784c45d6" },
        { size: 8000000, sha256: "c9cd222dd0f68d7ae2f997bd78bdb0d9694e7886bd02a61c3cbe4053702019cb" },
        { size: 8000000, sha256: "8c1b74f8f837d7584488504f11f5c99df40d145a04e7eae6828011d14154bae7" },
        { size: 8000000, sha256: "52d193a1076315a9339cd748421bf5264aaf678646297c6bd59e8b3b7da2d8c0" },
        { size: 8000000, sha256: "8861eafac46c452cffe65d15e80e7b6628b46d4ac7fce05d98eec685ad40950d" },
        { size: 8000000, sha256: "318219b8404f467648ad9129f4363e8aad58d2a2990f8ca819f51f50b0899a43" },
        { size: 8000000, sha256: "541f0a8b01540e6444814a2d5aeb4128805f39ce578ad351c7350c75d6ca65e6" },
        { size: 8000000, sha256: "68f933648781db80620fa09c11133117fc3d77f7a788ae49d8a0b4955077f662" },
        { size: 8000000, sha256: "464561e14a512c081f87958f05a130d99802cb331e99e8a295e098268000bac8" },
        { size: 8000000, sha256: "4ba9e578c699ab4083893b148f5ffb32a0eb91c595a0bf87f6a8828021b30d6f" },
        { size: 8000000, sha256: "25e1f1914708e5d63c339e8299e72fa2405c882fc4d875e92ab5d760e3086bd8" },
        { size: 8000000, sha256: "f2b69486dc8eb1f85bba7f3dca3ac57c8c2fb85030b485afc71dfeea37b3a0dd" },
        { size: 8000000, sha256: "0a2526d6645cb83729ba3f64c0caa3ea17e2a13759e1311157878f5e2b678b28" },
        { size: 8000000, sha256: "d06b1566f680866ab924c0ee66544d8f2ff1e729f6caa79db9c53302e4082cf8" },
        { size: 8000000, sha256: "01be197e8ca0e5e8cfd357a481bc66289a35373d0f890b2856c84b9c7bc027e1" },
        { size: 8000000, sha256: "cf5b10ac16b58e9b78cc280ec4add38d5c186f9036519ed817f7bb1e6b809d52" },
        { size: 8000000, sha256: "761c1d9d7d8360a051759499f882bb14791571986f198b91d93e60df8c867670" },
        { size: 8000000, sha256: "1e4ce87d32d2ecfcf162e720977b1d187a78d74e128ce7f3347c83ba5a0d40d6" },
        { size: 8000000, sha256: "10ae583287d763df4710259dc81b0436ee42db2fc9adcf510610e895507ae904" },
        { size: 8000000, sha256: "bee2ba800c7cfb50b31672636a7f6c6b987ac18516cf6440dfc7544e4947dd05" },
        { size: 8000000, sha256: "0a164a0d78d391f8516ccef2919fd9e0ffa173310e714dc7e57609bd340edecf" },
        { size: 8000000, sha256: "f433e50bbbce017e3ccc1a1d05a699ad01bf324ce5ae79840fa218dac38b44b5" },
        { size: 8000000, sha256: "c70e75a6f98c2387f9dae03787c7b5c07fceb20f84d29f08e44b68bfcb461641" },
        { size: 8000000, sha256: "a7f91093b16f08c4229d0759979b5c4527f7468875d053972eeaf708098a889c" },
        { size: 8000000, sha256: "1a3c6aee1bbdf616b81fcb98cfeab7b645b2d1aa267eab403022ed66a00f72eb" },
        { size: 8000000, sha256: "15f3a87d141be757e9dd8d7c25a37b9e7807b5d62b2baeaa0dd52bc6ebd41a73" },
        { size: 8000000, sha256: "fa29f83967aac7e454057d242e59b4540d0396748b419244467c75a1b71fd53b" },
        { size: 8000000, sha256: "dc61b5c993557215d5a6ed9dee66e1b749a2430c2fc05283fec383fa0ce983ce" },
        { size: 8000000, sha256: "a376cb5dd99aea000576d08a50c5351adc47162c2b2179d904ad4a2328aef615" },
        { size: 8000000, sha256: "f3af98a66baa0f514ce8e6a9fb82572e765d500ecb4bee94c909f786b94cbfc1" },
        { size: 8000000, sha256: "645c5a4cf8f434fe3a5ad69fe0aa19e1f6c7507bf6f6124bb0b3bd48109242f8" },
        { size: 8000000, sha256: "dca8161972f1baf29093dac6f044fcb22ef359963df38b5278627781fe075fa1" },
        { size: 8000000, sha256: "1fbcb9d6f8f0632be80d4e09100270214e66f4b9f45fb5d10ad8cc9ae8315c7a" },
        { size: 8000000, sha256: "729fb48cfd645525214b00f71f3fb5885ca9256c368cd65b6db8e50f2b80a864" },
        { size: 8000000, sha256: "95a04d5e152012e87b5c036dd3136d48493c0c507a62fb02563bd59901c5d5ae" },
        { size: 8000000, sha256: "79f3ca857f1a2e339975eb88060f651fcbc76868f4a71fe66aa52e03bdaa98c4" },
        { size: 8000000, sha256: "4e836a50338f749d9762e3a56730240a284201930ec1b47bc6efcb47227bd28e" },
        { size: 8000000, sha256: "872762049ed48ae9ef580d805e72e0643277cc5242842c4f36e669cb543a20f2" },
        { size: 8000000, sha256: "40792d5788ed086b217a255b8dc4f0297b5c5b379c86431c2b589f1ce042ccad" },
        { size: 8000000, sha256: "9245fe880dbec2c17b10dd1e90d0311010d2eacd4ececae4001dae959323368f" },
        { size: 8000000, sha256: "9c55f6879629f7702b734c8ef225f3cd3554c5b7902b4f208acc48e54674d685" },
        { size: 8000000, sha256: "7f4fc13e46a37e7b92d17aeb322f6ea9a43c32748b894a148e7aaf42197b7105" },
        { size: 8000000, sha256: "4ce1baba8ed4efe59b0d4c3d57cc049490ec8b2a5b38301b4cf12ea3eba3a53b" },
        { size: 8000000, sha256: "74790440323d76834fb21b3814ab7fc89b0292d1346619e4ac04263dcb950e2d" },
        { size: 8000000, sha256: "6b9ef4b521536286ffcab4621eb45eebdcbdd09ea5b766d697a1af89658aa6c6" },
        { size: 8000000, sha256: "cc2390cebecafe9b8aed5aabdf02f65d31a9aedf5f85627f4a4f472f65231590" },
        { size: 8000000, sha256: "455371a36ff54bbfb679b6e399e81710634f1d4d4714041881dee74c94c6c2cf" },
        { size: 8000000, sha256: "b345983567620a95b6841386b1352a2c3dd9ffcef2475fbe0ac907497b7db3ad" },
        { size: 8000000, sha256: "ff34b5b62b1d73691d2f13582208cb04991735eadb82e114e8bac98193746288" },
        { size: 8000000, sha256: "533dfbc0b3694eedc11ad1aba1da4f9e78216c948c35c694cac57c816da0df73" },
        { size: 8000000, sha256: "94572335b2eb00a80866edc19be1a01f5a94e247088d5589fd370d4c0bd2d808" },
        { size: 8000000, sha256: "699ee6a83baa5d2e181d7840f395ae6c91d0be8cdcdf2904780342fc0f89592b" },
        { size: 8000000, sha256: "75f80212f02292c910dd75238be08607143713150a281eecad78a63beeac00e6" },
        { size: 8000000, sha256: "57499128b62dffb2ebb9be0574e358f358c551c487f1153932b911f3b785d49c" },
        { size: 8000000, sha256: "8afbdce4fdf91e76b9aec5aeb93e51e129928e547175a9468d0270c127b99029" },
        { size: 8000000, sha256: "b9454231a942bde37c4185e87756b3a6c56f8c36a6571c170649fae72de9eb93" },
        { size: 8000000, sha256: "27db1c8e240b908c6b3f32e9066eb6ba2cd2e21b21b9728c3ab00552c66dd46d" },
        { size: 8000000, sha256: "bec04a3be853df255377bc73e31d3f541cc4912d38e0339e9f03326d8dbb0ba8" },
        { size: 8000000, sha256: "b156d05860cf49bb154bd6ebf30cea62a2b384239a5cf4f2aa9a5cdf4bb74df4" },
        { size: 8000000, sha256: "4ca4f1f6f9cba11612f3f31439c18bdd9c5306696225bed2d1bf5b6c8a1e6d53" },
        { size: 8000000, sha256: "d1ae3fbc29330865634dd02329fbe6ce4828b5c8133de20541087d5845671ca0" },
        { size: 1271979, sha256: "f34a1b17f2328015de993bcfb1a8096560056a6d0cdc320895fdca3b2c6c2fc2" },
      ],
    },
    {
      name: "tokenizer.json",
      size: 16020604,
      sha256: "f6df10ec83bea993035b2dd7c39345a3d4fcf23421c2adb6cb4ffc1e6d1bc4b5",
      pieces: [
        { size: 8000000, sha256: "d6bd0868d52bf79c8ffb90e88ec9357e83453ee99e1f550a73fd784cf9f5112c" },
        { size: 8000000, sha256: "13f2722a262b72f094cd8d5a05302f449fe3a64873d71a6e8f580b06dc525a31" },
        { size: 20604, sha256: "62806840ce14569239e7fb5a75817f159c0d096a187e3fe81d00f9380c49c363" },
      ],
    },
    {
      name: "tokenizer_config.json",
      size: 711,
      sha256: "233beed1f1095cccfc7907cde31a8d90a0c6aa4fdfaf6493f8e55fd162e81ae6",
      pieces: [
        { size: 711, sha256: "233beed1f1095cccfc7907cde31a8d90a0c6aa4fdfaf6493f8e55fd162e81ae6" },
      ],
    },
  ],
  stallSeconds: 60,
  labels,
  kinds,
  join: { kind: "address", onlyJoined: ["country"] satisfies (typeof labels)[number][] },
  strongFrom: 0.9,
  windowTokens: 2048,
  selfTest: {
    text: "Patient: Ana Lucía Ferreira, ﬁled by राजेश कुमार at 14 Orchard Lane, Leeds LS6 2QT.",
    spans: [
      { label: "first_name", start: 9, end: 12 },
      { label: "full_name", start: 9, end: 27 },
      { label: "person", start: 9, end: 27 },
      { label: "middle_name", start: 13, end: 18 },
      { label: "last_name", start: 19, end: 27 },
      { label: "first_name", start: 37, end: 42 },
      { label: "full_name", start: 37, end: 48 },
      { label: "person", start: 37, end: 48 },
      { label: "last_name", start: 43, end: 48 },
      { label: "street_address", start: 52, end: 67 },
      { label: "city", start: 69, end: 74 },
      { label: "postal_code", start: 75, end: 82 },
    ],
  },
};
