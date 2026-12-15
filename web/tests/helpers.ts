import { generateId } from "ai";
import { getUnixTime } from "date-fns";

export const SIGNED_IN_STATE = "playwright/.auth/user.json";

export function generateRandomTestUser() {
  const email = `test-${getUnixTime(new Date())}@playwright.com`;
  const password = generateId();

  return {
    email,
    password,
  };
}

export function generateTestMessage() {
  return `Test message ${Date.now()}`;
}
