import { test as setup } from "@playwright/test";
import { encode } from "next-auth/jwt";
import postgres from "postgres";
import { SIGNED_IN_STATE } from "./helpers";

const TEST_EMAIL = "playwright@akane.waseda.jp";
// The dev server runs over http, where Auth.js uses the cookie name without the __Secure- prefix.
const COOKIE_NAME = "authjs.session-token";

async function findOrCreateTestUser(): Promise<string> {
  const sql = postgres(process.env.POSTGRES_URL ?? "");
  try {
    const [existing] = await sql<
      { id: string }[]
    >`select id from "User" where email = ${TEST_EMAIL}`;
    if (existing) {
      return existing.id;
    }
    const [created] = await sql<
      { id: string }[]
    >`insert into "User" (email, "emailVerified") values (${TEST_EMAIL}, true) returning id`;
    return created.id;
  } finally {
    await sql.end();
  }
}

setup("create a signed-in session", async ({ baseURL, context }) => {
  const id = await findOrCreateTestUser();
  const value = await encode({
    salt: COOKIE_NAME,
    secret: process.env.AUTH_SECRET ?? "",
    token: { email: TEST_EMAIL, id, type: "regular" },
  });

  await context.addCookies([
    { httpOnly: true, name: COOKIE_NAME, sameSite: "Lax", url: baseURL, value },
  ]);
  await context.storageState({ path: SIGNED_IN_STATE });
});
