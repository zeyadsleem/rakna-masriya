import { expect, test } from "@playwright/test";
test("3D ring road: movement, steering return, parking win", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "ركنة مصرية" })).toBeVisible();
  await page.screenshot({ path: "screenshots/menu.png" });
  await page.locator('[data-level="0"]').click();
  await expect(page.locator("#controls")).toBeVisible();
  const start = await page.evaluate(() => (window as any).__rakna);
  await page.keyboard.down("ArrowUp");
  await page.waitForTimeout(1500);
  await page.keyboard.down("ArrowRight");
  await page.waitForTimeout(700);
  const moving = await page.evaluate(() => (window as any).__rakna);
  await page.keyboard.up("ArrowRight");
  await page.waitForTimeout(500);
  const centered = await page.evaluate(() => (window as any).__rakna);
  await page.screenshot({ path: "screenshots/gameplay.png" });
  await page.keyboard.up("ArrowUp");
  expect(moving.x).toBeGreaterThan(start.x + 80);
  expect(moving.speed).toBeGreaterThan(80);
  expect(Math.abs(centered.steer)).toBeLessThan(0.15);
  console.log("metrics", start, moving, centered);
  expect(moving.fps).toBeGreaterThan(5);
  expect(moving.trafficTypes).toEqual(expect.arrayContaining(["microbus", "tuktuk"]));
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => (window as any).__rakna.teleportToStop());
    await page.waitForTimeout(350);
  }
  const afterStops = await page.evaluate(() => (window as any).__rakna);
  expect(afterStops.stopIndex).toBe(3);
  await page.evaluate(() => (window as any).__rakna.teleportToBay());
  await expect(page.locator("#result")).toBeVisible({ timeout: 4000 });
  await page.screenshot({ path: "screenshots/result.png" });
  const manifest = await page.evaluate(async () => (await fetch("/manifest.webmanifest")).ok);
  expect(manifest).toBeTruthy();
});
