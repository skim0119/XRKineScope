import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

test("records an explicitly selected webcam with a frozen region and manual calibration available", async ({
  page,
  request,
  context,
}) => {
  const camera = "usb-fixture";
  const saved = await request.put("/api/calibration?camera=" + camera, {
    data: {
      width: 1920,
      height: 1080,
      fx: 1500,
      fy: 1500,
      cx: 960,
      cy: 540,
      k1: 0,
      k2: 0,
      k3: 0,
      p1: 0,
      p2: 0,
      rms: 0.1,
      board: { innerCols: 9, innerRows: 6, squareSizeM: 0.025 },
      viewCount: 5,
      savedAt: new Date().toISOString(),
    },
  });
  expect(saved.ok()).toBe(true);
  await page.goto("/phone.html?usb");
  await page.getByText("Find webcams").click();
  await page.getByLabel("Video input").selectOption({ index: 1 });
  await page.getByLabel("Phone ID").fill("usb-fixture");
  await page.getByRole("switch", { name: "Camera" }).click();
  await expect(page.getByRole("switch", { name: "Camera" })).toBeChecked();
  await expect(page.getByText("usb-fixture", { exact: true })).toBeVisible();
  const desktop = await context.newPage();
  await desktop.route("**/api/host", route => route.fulfill({
    json: { addresses: ["192.0.2.1"], httpsPort: 443, invite: "test" },
  }));
  await desktop.goto("/");
  await expect(desktop.getByRole("button", { name: "Space sync" })).toBeEnabled();
  const cameras = desktop.getByRole("combobox", { name: "Cameras" });
  const lens = "Lens calibrated · 1920×1080 · 0.10 px RMS";
  await expect(page.getByText(lens)).toBeVisible();
  await expect(desktop.getByText(lens)).toBeVisible();
  await cameras.selectOption({ label: "No camera" });
  const pairing = desktop.getByRole("img", { name: /QR code for/ });
  await expect(pairing).toBeVisible();
  await expect(desktop.getByText(lens)).toHaveCount(0);
  await expect(page.getByText(lens)).toBeVisible();
  await expect(desktop.getByLabel("Phone picture")).toHaveCount(0);
  await expect(desktop.getByRole("button", { name: "Record", exact: true })).toHaveCount(0);
  await expect(page.getByRole("switch", { name: "Camera" })).toBeChecked();
  const videoTime = () => page.locator("video").first().evaluate((video: HTMLVideoElement) => video.currentTime);
  const hiddenAt = await videoTime();
  await expect.poll(videoTime).toBeGreaterThan(hiddenAt);
  await cameras.selectOption(camera);
  await expect(desktop.getByLabel("Phone picture")).toBeVisible();
  await expect(pairing).toBeHidden();
  await desktop.getByText("CW500 calibration").click();
  await expect(desktop.getByRole("dialog")).toBeVisible();
  await desktop.getByRole("dialog").getByText("Close").click();
  await desktop.getByText("Recording region").click();
  const box = await desktop.getByLabel("Draw recording region").boundingBox();
  if (!box) throw Error("Missing crop canvas");
  await desktop.mouse.move(box.x + 12, box.y + 10);
  await desktop.mouse.down();
  await desktop.mouse.move(box.x + box.width - 20, box.y + box.height - 20);
  await desktop.mouse.up();
  await desktop.getByText("Save region").click();
  await expect(desktop.getByText("Saved for future recordings")).toBeVisible();
  await desktop.getByLabel("Bake later").check();
  const noted = page.waitForResponse((r) => r.url().endsWith("/api/takes"));
  await desktop.getByRole("button", { name: "Record", exact: true }).click();
  await expect(desktop.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  await page.waitForTimeout(1400);
  let resume!: () => void;
  const hold = new Promise<void>(resolve => { resume = resolve; });
  await page.route("**/api/usb-chunk**", async route => {
    if (route.request().url().includes("&finish")) await hold;
    await route.continue();
  });
  await desktop.getByRole("button", { name: "Stop", exact: true }).click();
  try {
    await expect(desktop.getByRole("button", { name: "Saving…" })).toBeDisabled();
  } finally {
    resume();
  }
  const response = await noted;
  expect(response.ok()).toBe(true);
  const take = await response.json();
  expect(take.look).toBeNull();
  expect(response.request().postDataJSON().bake).toBe(false);
  const clip = join(process.cwd(), "test-results", "xrk-data", "captures", take.file);
  const json = clip.replace(/\.[^.]+$/, ".json");
  const sidecar = JSON.parse(readFileSync(json, "utf8"));
  expect(sidecar.calibration.roi.width).toBeLessThan(1);
  expect(sidecar.frames.length).toBeGreaterThan(1);
  const original = readFileSync(clip);
  await desktop.getByText("Bake saved recording").click();
  await expect(desktop.getByLabel("Correct distortion")).toBeDisabled();
  await expect(desktop.getByLabel("Correct distortion")).toBeChecked();
  await desktop.getByLabel("Saved take JSON").setInputFiles(json);
  const baked = desktop.waitForResponse((r) => r.url().endsWith("/api/takes"), { timeout: 45000 });
  await desktop.getByRole("button", { name: "Bake take" }).click();
  const result = await (await baked).json();
  expect(result.look).toBe(true);
  expect(result.output).toContain(".rectified-crop");
  expect(readFileSync(clip)).toEqual(original);
  const again = await request.post("/api/takes", {
    data: { ...sidecar, bake: true, crop: true, undistort: false, overlays: false },
  });
  expect(await again.json()).toMatchObject({ look: true, output: expect.stringContaining(".rectified-crop.") });
  expect(readFileSync(clip)).toEqual(original);
  await desktop.close();
});
