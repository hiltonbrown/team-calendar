// biome-ignore-all lint/performance/useTopLevelRegex: Playwright locators run once per journey.
import { withOrg } from "../../../apps/app/lib/navigation/org-url.js";
import { releaseEnvironment, requiredFixture } from "./environment.js";
import { expect, test, useRole } from "./fixture.js";
import {
  readProviderSnapshot,
  requireExactProviderState,
} from "./provider-snapshot.js";

const { fixtures } = releaseEnvironment();

test("calendar feed displays and copies the exact active URL", async ({
  browser,
}) => {
  const { context, page } = await useRole(browser, "admin");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`/feeds/${fixtures.feeds.primary}`);
  const field = page.getByLabel(/Subscribe URL for/u);
  const displayed = await field.inputValue();
  expect(displayed).toMatch(/^https:\/\/.+\/ical\/.+\.ics$/u);
  await page.getByRole("button", { name: "Copy URL" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    displayed
  );
  await expect(page.getByRole("status")).toHaveText("Subscribe URL copied.");
  await context.close();
});

test("an ambiguous submission exposes recovery without issuing another create", async ({
  browser,
}) => {
  const { context, page } = await useRole(browser, "admin");
  const before = readProviderSnapshot(fixtures.records.recovery);
  expect(before.matches).toHaveLength(1);
  const [candidate] = before.matches;
  if (!candidate) {
    throw new Error("Recovery fixture has no exact provider candidate");
  }
  await page.goto(
    withOrg(
      `/plans?personId=${fixtures.people.recovery}`,
      fixtures.organisations.primary
    )
  );
  const row = page.locator(`tr:has(a[href*="${fixtures.records.recovery}"])`);
  await expect(row).toBeVisible();
  await row.getByText("Resolve Xero submission").click();
  await row.getByLabel("Recovery reason").fill("Controlled release recovery");
  await row.getByRole("button", { name: "Check Xero candidates" }).click();
  await row
    .getByRole("button", { name: `Attach ${candidate.remoteId}` })
    .click();
  await expect(row).toContainText("Submitted");
  await expect(
    row.getByRole("button", { name: "Retry submission" })
  ).toHaveCount(0);
  await page.reload();
  await expect(
    page.locator(`tr:has(a[href*="${fixtures.records.recovery}"])`)
  ).toHaveCount(1);
  const after = readProviderSnapshot(fixtures.records.recovery);
  expect(after.matches).toEqual(before.matches);
  expect(requireExactProviderState(after, "submitted")).toBe(
    candidate.remoteId
  );
  await context.close();
});

test("a definitive failed submission can be retried to a known state", async ({
  browser,
}) => {
  const { context, page } = await useRole(browser, "viewer");
  const before = readProviderSnapshot(fixtures.records.retry);
  await page.goto(
    withOrg(
      `/plans?personId=${fixtures.people.retry}`,
      fixtures.organisations.primary
    )
  );
  const row = page.locator(`tr:has(a[href*="${fixtures.records.retry}"])`);
  await expect(row).toContainText(/Submit failed|Xero sync failed/u);
  await row.getByRole("button", { name: "Retry submission" }).click();
  await page
    .getByRole("button", { name: /confirm|retry/iu })
    .last()
    .click();
  await expect(row).toContainText("Submitted");
  const after = readProviderSnapshot(fixtures.records.retry);
  const remoteId = requireExactProviderState(after, "submitted");
  expect(before.matches.map((candidate) => candidate.remoteId)).not.toContain(
    remoteId
  );
  await context.close();
});

test("calendar shows the controlled published record", async ({ browser }) => {
  const { context, page } = await useRole(browser, "viewer");
  await page.goto("/calendar");
  await expect(
    page.getByText(requiredFixture("TC_E2E_CALENDAR_EVENT_LABEL")).first()
  ).toBeVisible();
  await context.close();
});
