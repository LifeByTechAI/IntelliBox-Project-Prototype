'use strict';

const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function checkGraph(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 840 }, acceptDownloads: true });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const snapshot = () => page.evaluate(() => JSON.stringify(localStorage));
  const checkWidth = async () => {
    for (const selector of ['html', '#main']) {
      assert.ok(await page.locator(selector).evaluate(el => el.scrollWidth <= el.clientWidth),
        `Horizontal overflow in ${selector} at ${width}px`);
    }
  };

  await page.goto(pathToFileURL(resolve(__dirname, '../index.html')).href);
  const before = await snapshot();
  if (width <= 1080) await page.getByRole('button', { name: 'Open menu' }).click();
  await page.locator('[data-page=graph]').click();
  await page.locator('#graph-title').waitFor();
  const tree = page.locator('#graph-tree');
  const root = tree.locator('.graph-root');
  const focus = page.locator('#graph-focus');
  const min = page.locator('#graph-min');
  const choices = () => focus.evaluate(el => Array.from(el.options, option => option.value));
  assert.equal(await min.inputValue(), '2');
  await root.waitFor();
  await checkWidth();

  const related = page.locator('[data-related]').first();
  const relatedId = await related.getAttribute('data-related');
  await related.click();
  assert.equal(await focus.inputValue(),relatedId);
  await page.locator('#graph-mode-topics').click();
  const firstLink = await tree.locator('.graph-branch').first().getAttribute('aria-label');
  await page.locator('#graph-next').click();
  assert.notEqual(await tree.locator('.graph-branch').first().getAttribute('aria-label'),firstLink);
  await page.locator('#graph-prev').click();
  assert.equal(await tree.locator('.graph-branch').first().getAttribute('aria-label'),firstLink);

  // A strict filter can remove every edge. Relaxing it must restore navigation.
  for (const threshold of ['3', '5', '10', '1']) {
    await min.selectOption(threshold);
    assert.equal(await min.inputValue(), threshold);
  }
  await page.locator('#graph-mode-people').click();
  const people = await choices();
  const current = await focus.inputValue();
  const other = people.find(value => value && value !== current);
  assert.ok(other, 'Expected another correspondent in the sample mailbox');
  await focus.selectOption(other);
  assert.equal(await focus.inputValue(), other);
  await root.waitFor();
  await page.locator('#graph-mode-topics').click();
  const topics = await choices();
  assert.notDeepEqual(topics, people, 'Topic mode should offer a different set of roots');
  await tree.locator('.graph-branch').first().click();
  const details = page.locator('#graph-details');
  await details.waitFor();
  assert.ok((await details.innerText()).trim(), 'Selected edge has no details');
  await checkWidth();
  await page.locator('#graph-pivot').click();
  const pivot = await focus.inputValue();
  assert.notDeepEqual(await choices(), topics, 'Pivot should switch root types');
  assert.ok(pivot && people.includes(pivot), 'Pivot should focus a correspondent');
  await root.waitFor();
  await checkWidth();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#graph-export').click()
  ]);
  const graph = JSON.parse(await readFile(await download.path(), 'utf8'));
  for (const key of ['topics', 'people', 'edges', 'related']) {
    assert.ok(Array.isArray(graph[key]) && graph[key].length, `Missing graph data in ${key}`);
  }

  const leaf = tree.locator('.graph-leaf[data-act=open]').first();
  const threadId = await leaf.getAttribute('data-id');
  assert.ok(threadId, 'Expected a conversation ID on the graph leaf');
  await leaf.click();
  await page.locator('.reader .subject-line').waitFor();
  assert.equal(await page.locator('.item.selected').getAttribute('data-id'), threadId);
  const selectedPerson = graph.people.find(n=>n.id===pivot);
  assert.ok(selectedPerson.threadIds.includes(threadId));
  await page.getByRole('button',{name:'More options'}).click();
  await page.getByRole('button',{name:'View contact in graph'}).click();
  assert.equal(await focus.inputValue(),pivot);
  assert.equal(await page.locator('#graph-mode-people').getAttribute('aria-pressed'),'true');
  assert.equal(await snapshot(), before, 'Exploring the graph changed the stored mailbox');
  assert.deepEqual(errors, []);
  await page.close();
  console.log(`Graph filters, pivot, export and conversation navigation passed at ${width}px`);
}

async function main() {
  const executablePath = process.env.CHROME_PATH;
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' });
  try {
    for (const width of [1440, 390, 320]) await checkGraph(browser, width);
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
