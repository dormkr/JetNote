import { test, expect } from "@playwright/test";

test("home page renders the JetNote shell", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "JetNote" })).toBeVisible();
  await expect(page.getByRole("button", { name: /record/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /enable midi/i })).toBeVisible();
});
