import { expect, test } from "@playwright/test";

test.describe("Authentication", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("login page renders correctly", async ({ page }) => {
    await page.goto("/login");
    await expect(
      page.getByRole("heading", { name: "Sign in to Waseda Answers" })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Continue with Google" })
    ).toBeVisible();
  });

  test("signed-out visitors are sent to the login page", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL("/login");
  });

  test("a refused sign-in shows the student account message", async ({
    page,
  }) => {
    await page.goto("/login?error=AccessDenied");
    await expect(
      page.getByText("Waseda student Google account,")
    ).toBeVisible();
  });
});
