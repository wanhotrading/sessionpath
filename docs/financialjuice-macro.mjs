// Used only after a FinancialJuice Discord record passes the source checks.
const MACRO_TAG = /(?:^|\s)\$MACRO(?=$|[\s.,;:!?])/iu;
const CENTRAL_BANK = /(?:^|[\s:])(?:ECB|BOE|BOJ|BOC|RBA|RBNZ|SNB|FED|FOMC|European Central Bank|Bank of England|Bank of Japan|Federal Reserve)(?:['’]s\s+[^:]{1,90})?\s*:/iu;

export function attributedCentralBank(title) {
  return CENTRAL_BANK.test(title);
}

export function financialJuiceMacro(title) {
  return MACRO_TAG.test(title) || attributedCentralBank(title);
}
