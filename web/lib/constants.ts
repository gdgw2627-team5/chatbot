export const isProductionEnvironment = process.env.NODE_ENV === "production";
export const isDevelopmentEnvironment = process.env.NODE_ENV === "development";
export const isTestEnvironment = Boolean(
  process.env.PLAYWRIGHT_TEST_BASE_URL ||
    process.env.PLAYWRIGHT ||
    process.env.CI_PLAYWRIGHT
);

export const STUDENT_EMAIL_DOMAINS = [
  "akane.waseda.jp",
  "asagi.waseda.jp",
  "fuji.waseda.jp",
  "moegi.waseda.jp",
  "ruri.waseda.jp",
  "suou.waseda.jp",
  "toki.waseda.jp",
];

export function isStudentEmail(email: string): boolean {
  return STUDENT_EMAIL_DOMAINS.some((domain) =>
    email.toLowerCase().endsWith(`@${domain}`)
  );
}

export const suggestions = [
  "What's the credit limit per semester in my school?",
  "Can I take courses offered by another department?",
  "How do I get permission to work part-time on a student visa?",
  "What do I need to renew my residence card?",
];
