/// Masks bank account numbers so they never reach a terminal, a log or a
/// screenshot that gets pasted somewhere.
///
/// Danske names its exports after the account, e.g.
/// `Example-FI3480002026925635-20261201.csv`, so printing a filename leaks an
/// IBAN. The date part is kept on purpose: it is the half that tells two
/// statements apart, and it is not personal.

/// IBAN shape: two letters, two check digits, then the account digits.
const IBAN = /\b([A-Z]{2}\d{2})[A-Z0-9]{8,30}\b/gi;

/// Any other long digit run, such as a plain account number without a country
/// prefix. Ten is the threshold so an eight-digit date like `20261201` survives.
const LONG_DIGITS = /\d{10,}/g;

const MASK = "…";

export function redactAccountNumbers(text: string): string {
  return text.replace(IBAN, `$1${MASK}`).replace(LONG_DIGITS, MASK);
}
