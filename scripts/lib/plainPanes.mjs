// Increase Contrast and Reduce Transparency leave no glass: every control is a plain pane, and has to be read.

import { baseUrl } from "./browsers.mjs";
import { weakOnGlass } from "./contrast.mjs";

const DESK = { width: 1280, height: 820 };
const PHONE = { width: 390, height: 760 };

/** Goes through the pages of `slugs` by their links in one light and one dark theme, and opens what they open. */
async function tour(browser, slugs, { features, contrast, isDeaf }) {
  const context = await browser.newContext({ viewport: DESK, colorScheme: "light" });
  const page = await context.newPage();
  const weak = {};
  let labels = 0;
  let theme = "light";
  const read = async (where) => {
    const found = await weakOnGlass(page);
    labels += found.read;
    if (found.weak.length) weak[`${where}, ${theme}`] = found.weak;
  };
  const turn = async () => {
    await page.locator('.docs-top button[aria-label^="Switch to"]').click();
    theme = theme === "light" ? "dark" : "light";
    await page.waitForTimeout(150);
  };
  const both = async (where) => {
    for (let i = 0; i < 2; i++) {
      if (i) await turn();
      await read(where);
      const opener = page.locator(".component-workbench__frame [aria-haspopup], .docs-glass-nav [aria-haspopup]").locator("visible=true").first();
      if (!(await opener.count())) continue;
      await opener.click();
      await page.locator('[aria-haspopup][aria-expanded="true"]').first().waitFor();
      await page.waitForTimeout(700);
      await read(`${where}, open`);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector('[aria-haspopup][aria-expanded="true"]') && !history.state?.skloPanel);
      await page.waitForTimeout(400);
    }
  };
  // The settings come on over drawn glass. From the second page on, they are there first.
  await page.goto(`${baseUrl}/components/${slugs[0]}`, { waitUntil: "load" });
  await page.waitForSelector('.sklo-button[data-glass-mode="gl"]');
  if (contrast) await page.emulateMedia({ contrast });
  if (features) await (await context.newCDPSession(page)).send("Emulation.setEmulatedMedia", { features });
  if (isDeaf) await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => !document.querySelector('[data-glass-mode^="gl"]') && document.querySelector('[data-glass-mode="frost"]'));
  for (const slug of slugs) {
    await page.locator(`.docs-sidebar a[href="/components/${slug}"]`).click();
    await page.waitForFunction((path) => location.pathname === path && document.querySelector(".component-workbench__frame"), `/components/${slug}`);
    await page.waitForTimeout(250);
    await both(slug);
  }
  await page.setViewportSize(PHONE);
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(250);
  await both("phone");
  await context.close();
  return { labels, weak };
}

/** Everything on a control can be read where nothing draws its glass, also after a theme switch, and if it comes later. */
export async function checkPlainPanes(name, browser, slugs, check) {
  // Playwright's Firefox changes the setting without telling the page.
  const settings = [["Increase Contrast", { contrast: "more", isDeaf: name === "firefox" }]];
  // Playwright has no option for it, and only Chrome has the setting.
  if (name.startsWith("chrome")) settings.push(["Reduce Transparency", { features: [{ name: "prefers-reduced-transparency", value: "reduce" }] }]);
  await Promise.all(
    settings.map(async ([setting, options]) => {
      const { labels, weak } = await tour(browser, slugs, options);
      check(name, `${setting}: every label (≥ 4.5) and icon (≥ 3) on ${slugs.length} component pages can be read`, labels > slugs.length * 8 && !Object.keys(weak).length, `${labels} read; ${JSON.stringify(weak)}`);
    }),
  );
}
