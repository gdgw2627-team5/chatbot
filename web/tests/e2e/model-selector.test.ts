import { expect, test } from "@playwright/test";
import { chatModels, DEFAULT_CHAT_MODEL } from "../../lib/ai/models";

// Read names from the real model list so the tests do not drift when it changes.
const [, searchableModel, secondModel] = chatModels;
const defaultModel = chatModels.find((m) => m.id === DEFAULT_CHAT_MODEL);
if (!defaultModel) {
  throw new Error("DEFAULT_CHAT_MODEL must be one of chatModels");
}

test.describe("Model Selector", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("displays a model button", async ({ page }) => {
    const modelButton = page.getByTestId("model-selector");
    await expect(modelButton).toBeVisible();
  });

  test("starts on the default model", async ({ page }) => {
    await expect(page.getByTestId("model-selector")).toContainText(
      defaultModel.name
    );
  });

  test("opens model selector popover on click", async ({ page }) => {
    const modelButton = page.getByTestId("model-selector");
    await modelButton.click();

    await expect(page.getByPlaceholder("Search models...")).toBeVisible();
  });

  test("can search for models", async ({ page }) => {
    const modelButton = page.getByTestId("model-selector");
    await modelButton.click();

    const searchInput = page.getByPlaceholder("Search models...");
    await searchInput.fill(searchableModel.name);

    await expect(
      page.getByRole("option", { name: searchableModel.name })
    ).toBeVisible();
  });

  test("can close model selector by clicking outside", async ({ page }) => {
    const modelButton = page.getByTestId("model-selector");
    await modelButton.click();

    await expect(page.getByPlaceholder("Search models...")).toBeVisible();

    await page.keyboard.press("Escape");

    await expect(page.getByPlaceholder("Search models...")).not.toBeVisible();
  });

  test("shows available models", async ({ page }) => {
    const modelButton = page.getByTestId("model-selector");
    await modelButton.click();

    const availableModels = page.getByRole("group", { name: "Available" });
    await expect(availableModels).toBeVisible();
    await expect(
      availableModels.getByRole("option", { name: searchableModel.name })
    ).toBeVisible();
    await expect(
      availableModels.getByRole("option", { name: secondModel.name })
    ).toBeVisible();
  });

  test("can select a different model", async ({ page }) => {
    const modelButton = page.getByTestId("model-selector");
    await modelButton.click();

    await page.getByRole("option", { name: searchableModel.name }).click();

    await expect(page.getByPlaceholder("Search models...")).not.toBeVisible();
    await expect(modelButton).toContainText(searchableModel.name);
  });
});
