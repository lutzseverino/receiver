// Every built page as the plain page: without JavaScript, in the plain
// style, at 320, 360 and 390 px wide and on a desktop, readable whole and
// passing an automated WCAG 2.2 A and AA audit in every locale.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { audit } from "./support/audit.ts";
import { Browser, type Tab } from "./support/browser.ts";
import {
  builtSite,
  pagePath,
  serveSite,
  type BuiltSite,
} from "./support/site.ts";

const WIDTHS = [320, 360, 390, 1280];

let site: BuiltSite;
let origin: string;
// the same site with every page script stopped: axe needs the tab's timers,
// which a tab without JavaScript stops too
let scriptless: string;
let browser: Browser;
before(async () => {
  site = await builtSite();
  origin = await serveSite(site);
  scriptless = await serveSite(site, { scripts: false });
  browser = await Browser.launch();
});
after(() => browser?.close());

// Keep the viewport and script policy for a whole pass. Each navigation
// loads a fresh document at the target width, including a fresh JS realm
// for the audit. Pages with their own scripts get separate tabs below.
async function checkPages(
  url: string,
  widths: number[],
  javascript: boolean,
  check: (tab: Tab, where: string) => Promise<void>,
) {
  for (const width of widths) {
    const tab = await browser.open("about:blank", { width, javascript });
    try {
      for (const file of site.pages) {
        await tab.goto(url + pagePath(file));
        await check(tab, `${file} at ${width} px`);
      }
    } finally {
      await tab.close();
    }
  }
}

test("every page reads whole without JavaScript, in the plain style, at every width", async () => {
  await checkPages(origin, WIDTHS, false, async (tab, where) => {
    const layout = await tab.evaluate(() => {
      const view = document.documentElement.clientWidth;
      const cut = [...document.body.querySelectorAll("*")]
        .filter((element) => {
          const box = element.getBoundingClientRect();
          return box.width > 0 && (box.left < -0.5 || box.right > view + 0.5);
        })
        .map((element) => element.outerHTML.slice(0, 80));
      const h1 = document.querySelector("h1")!.getBoundingClientRect();
      const style = getComputedStyle(document.body);
      return {
        overflow: document.documentElement.scrollWidth - view,
        cut,
        h1: h1.width > 0 && h1.height > 0,
        background: style.backgroundColor,
        color: style.color,
      };
    });
    assert.equal(layout.overflow, 0, `${where} scrolls sideways`);
    assert.deepEqual(layout.cut, [], `${where} cuts elements off`);
    assert.ok(layout.h1, `${where} shows its h1`);
    // the display's colours: blue on near-black
    assert.equal(layout.background, "rgb(5, 6, 7)", where);
    assert.equal(layout.color, "rgb(120, 220, 255)", where);
  });
});

test("every plain page, in every locale, passes the WCAG 2.2 A and AA audit", async () => {
  await checkPages(scriptless, [320, 1280], true, async (tab, where) => {
    assert.equal(
      await tab.evaluate(() => document.querySelector("[data-email] a")),
      null,
      "no page script ran",
    );
    const violations = await audit(tab);
    assert.deepEqual(violations, [], where);
  });
});

test("reply with JavaScript running passes the audit too", async () => {
  for (const file of site.pages.filter((page) => page.includes("contact/"))) {
    const tab = await browser.open(origin + pagePath(file), { width: 1280 });
    const violations = await audit(tab);
    await tab.close();
    assert.deepEqual(violations, [], file);
  }
});

test("the audit finds a violation where there is one", async () => {
  const tab = await browser.open(`${scriptless}/`, { width: 1280 });
  await tab.evaluate(() => {
    document.querySelector("main")!.append(document.createElement("img"));
  });
  const violations = await audit(tab);
  await tab.close();
  assert.ok(violations.some((violation) => violation.startsWith("image-alt:")));
});

test("the audit waits for the page's transitions to settle", async () => {
  // as the reply script enables SEND, which fades in from half opacity
  const tab = await browser.open(`${scriptless}/`, { width: 1280 });
  await tab.evaluate(() => {
    const button = document.createElement("button");
    button.textContent = "Send";
    button.style.opacity = "0.5";
    document.querySelector("main")!.append(button);
    button.getBoundingClientRect();
    button.style.transition = "opacity 2s";
    button.style.opacity = "1";
  });
  const violations = await audit(tab);
  await tab.close();
  assert.deepEqual(violations, []);
});
