/**
 * The loan group under test (LOAN_GROUP) and its landing page (BASE_URL_<GROUP> in .env).
 * A group exists once its BASE_URL_<GROUP> is set, so a new group needs no code here.
 *
 * These are functions, not constants: playwright.config.ts imports this file before it has read .env.
 */
const DEFAULT_GROUP = 'moih';
const DEFAULT_URL = 'https://app-sit.boontermeasycash.com:8443/register/moih';
const URL_PREFIX = 'BASE_URL_';

/** The groups that can be run: the default one and every group with a URL in .env. */
export function availableLoanGroups(): string[] {
  const fromEnv = Object.keys(process.env)
    .filter((name) => name.startsWith(URL_PREFIX) && process.env[name])
    .map((name) => name.slice(URL_PREFIX.length).toLowerCase());
  return [...new Set([DEFAULT_GROUP, ...fromEnv])];
}

/** The group to run. Throws for one without a URL, which would otherwise quietly run as moih. */
export function resolveLoanGroup(): string {
  const group = (process.env.LOAN_GROUP || DEFAULT_GROUP).trim().toLowerCase();
  const groups = availableLoanGroups();
  if (!groups.includes(group)) {
    throw new Error(
      `ไม่รู้จักกลุ่มสินเชื่อ LOAN_GROUP=${group} — กลุ่มที่ใช้ได้: ${groups.join(', ')} ` +
        `(ถ้าเป็นกลุ่มใหม่ ให้เพิ่ม ${URL_PREFIX}${group.toUpperCase()} ใน .env)`,
    );
  }
  return group;
}

/** Landing page of the group. Without LOAN_GROUP, BASE_URL (if set) is used. */
export function resolveBaseURL(): string {
  const group = resolveLoanGroup();
  const groupURL = process.env[`${URL_PREFIX}${group.toUpperCase()}`];
  return (process.env.LOAN_GROUP && groupURL) || process.env.BASE_URL || DEFAULT_URL;
}
