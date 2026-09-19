// E.164: a leading "+", country code, and up to 15 digits total, no
// spaces/dashes - what Cognito's phone_number attribute and SNS's Publish
// API both require. This is a format check only, not a real deliverability
// check (see docs/PLAN.md's Risks for SMS deliverability across countries).
const E164_PATTERN = /^\+[1-9]\d{6,14}$/;

export function isValidE164(phoneNumber: string): boolean {
  return E164_PATTERN.test(phoneNumber);
}
