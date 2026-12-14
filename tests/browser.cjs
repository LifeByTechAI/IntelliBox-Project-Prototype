'use strict';

const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function checkMailbox(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 840 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto(pathToFileURL(resolve(__dirname, '../index.html')).href);
  const snapshot = () => page.evaluate(() => JSON.stringify(localStorage));
  const before = await snapshot();
  if (width <= 780) await page.locator('.item').first().click();
  await page.getByRole('button', { name: 'Why grouped' }).click();
  const dialog = page.getByRole('dialog', { name: 'Why grouped' });
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /Score \d+/);
  await dialog.locator('summary').first().click();
  assert.ok(await dialog.locator('details').first().evaluate(el => el.open));
  await page.keyboard.press('Escape');

  if (width <= 1080) await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('button', { name: 'Thread lab' }).click();
  const result = page.locator('#lab-result');
  assert.match(await result.innerText(), /Reply linked to Q-104/);
  assert.match(await result.innerText(), /Waiting on Q-205/);
  await page.locator('#lab-ref').selectOption('none');
  assert.equal(await result.getAttribute('data-status'), 'ambiguous');
  await page.locator('#lab-parent').selectOption('Q-205');
  await page.locator('#lab-subject').check();
  await page.locator('#lab-late').check();
  assert.match(await result.innerText(), /Reply linked to Q-205/);
  await page.getByRole('button', { name: 'Quoted reply' }).click();
  assert.match(await result.innerText(), /Reply linked to Q-205/);
  await page.getByRole('button', { name: 'Conflicting clues' }).click();
  assert.match(await result.innerText(), /Reply linked to Q-104/);
  for (const selector of ['#main', '#lab-result']) {
    assert.ok(await page.locator(selector).evaluate(el => el.scrollWidth <= el.clientWidth),
      `Horizontal overflow in ${selector} at ${width}px`);
  }
  await page.locator('#lab-reset').click();
  assert.equal(await page.locator('#lab-parent').inputValue(), 'none');
  assert.equal(await page.locator('#lab-ref').inputValue(), 'Q-104');
  assert.equal(await snapshot(), before, 'Thread lab changed the stored mailbox');
  assert.deepEqual(errors, []);
  await page.close();
  console.log(`Inbox, evidence and thread lab passed at ${width}px`);
}

async function main() {
  const executablePath = process.env.CHROME_PATH;
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' });
  try {
    for (const width of [1440, 390, 320]) await checkMailbox(browser, width);
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
