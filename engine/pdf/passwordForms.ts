/**
 * The spellings a typed password is tried in, in order, with no repeats: as typed, then in
 * Unicode's composed and decomposed forms, since a file's password is one of the two and a keyboard
 * may give the other; then each without spaces at its ends, which a pasted one often carries
 * (docs/designs/password-protected-pdfs.md, section 4).
 */
export function passwordForms(typed: string): readonly string[] {
  const forms = [typed, typed.normalize("NFC"), typed.normalize("NFD")];
  return [...new Set([...forms, ...forms.map((form) => form.trim())])];
}
