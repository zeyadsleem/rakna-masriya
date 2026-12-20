import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  use: { baseURL: "http://localhost:4173", viewport: { width: 390, height: 844 }, video: "on" },
  webServer: {
    command: "./node_modules/.bin/vp preview --port 4173",
    port: 4173,
    reuseExistingServer: true,
  },
});
