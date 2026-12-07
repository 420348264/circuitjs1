import { chromium } from 'playwright-core';

const exe = process.env.HOME + '/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
  locale: 'zh-CN',
});
const errors = [];
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
await page.goto('file://' + process.env.HOME + '/workspace/goals/circuitjs-mobile-version-trial-build/files/CircuitJS-手机版-中文.html');
await page.waitForTimeout(6000);
await page.screenshot({ path: '/tmp/circuitjs-zh-new.png' });
const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 400));
console.log('BODY:', JSON.stringify(bodyText));
// Open the ... menu and look for the schematic import entry
const menuBtn = page.locator('text=⋯').first();
if (await menuBtn.count()) {
  await menuBtn.tap();
  await page.waitForTimeout(1200);
  const menuText = await page.evaluate(() => document.body.innerText);
  console.log('MENU HAS IMPORT:', /原理图图片|Import from schematic/i.test(menuText));
  console.log('MENU TEXT:', JSON.stringify(menuText.slice(0, 600)));
  await page.screenshot({ path: '/tmp/circuitjs-zh-menu.png' });
} else {
  console.log('MENU BUTTON NOT FOUND');
}
console.log('ERRORS:', errors.slice(0, 10).join('\n') || 'none');
await browser.close();
