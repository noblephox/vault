import { defineConfig, devices } from "@playwright/test"

const port = process.env.E2E_PORT ?? process.env.PORT ?? "3000"
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: "e2e",
  retries: process.env.CI ? 1 : 0,
  // Local before/after pictures (e2e/visual.spec.ts): never committed.
  snapshotPathTemplate: ".visual/{arg}{ext}",
  use: { baseURL },
  webServer: {
    command: process.env.E2E_SERVE_BUILT
      ? `PORT=${port} npm run serve:start`
      : `PORT=${port} npm run serve`,
    url: baseURL,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI && !process.env.E2E_PORT,
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
      testMatch:
        /(layout|motion|aside-card|row-centring|tables-matrix|cell-geometry|pager-anchor|list-turn|shell-navigation|filter-popups)\.spec\.ts/,
      grep: /structural alignment|side card|card beside it|row text and boxes|Calendar popover|Segmented indicator|TODO-TABLES matrix|table cells contain|turning the page|next page of a list|goes on from the lit row|a turned phone|a dialog a link opened|rows glide into Select Mode/,
    },
  ],
})
