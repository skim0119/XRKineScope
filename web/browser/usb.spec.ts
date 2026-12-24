import { expect, test } from "@playwright/test";

test("connects an explicitly selected webcam through the workstation", async ({ page }) => {
  await page.goto("/phone.html?usb");
  await page.getByText("Find webcams").click();
  await page.getByLabel("Video input").selectOption({ index: 1 });
  await page.getByLabel("Phone ID").fill("usb-fixture");
  await page.getByRole("switch", { name: "Camera" }).click();
  await expect(page.getByRole("switch", { name: "Camera" })).toBeChecked();
  await expect(page.getByText("usb-fixture", {exact:true})).toBeVisible();
});
