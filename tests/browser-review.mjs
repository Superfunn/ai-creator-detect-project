// Run against an existing preview server, with the path to an installed puppeteer-core.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const [puppeteerPath, base = 'http://127.0.0.1:4173/'] = process.argv.slice(2);
const { launch } = createRequire(import.meta.url)(puppeteerPath);
const browser = await launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844 });
  await page.goto(base);
  await page.type('#link', 'instagram.com/example');
  await page.click('#input button.primary');
  await page.evaluate(() => {
    const details = [...document.querySelectorAll('#report details')].find(node => node.querySelector('summary')?.textContent === '補充證據');
    details.open = true;
    const form = details.querySelector('form');
    const kind = form.querySelector('select');
    kind.value = 'creator';
    kind.dispatchEvent(new Event('change'));
    form.querySelector('input[type=url]').value = 'https://example.org/about';
    form.querySelector('textarea').value = '此人物由 AI 生成';
    form.querySelector('input:not([type])').value = 'Instagram';
    form.querySelector('label:not([hidden]) > input[type=checkbox]').checked = true;
    form.requestSubmit();
  });
  await page.waitForFunction(() => document.querySelector('#report h3')?.textContent.includes('較似 AI 生成'));
  await page.evaluate(() => {
    [...document.querySelectorAll('#report button')].find(button => button.textContent === '保存報告').click();
  });
  await page.waitForFunction(() => document.querySelector('#progress').textContent.includes('報告已保存'));
  const [saved] = await page.evaluate(() => new Promise((resolve, reject) => {
    const db = indexedDB.open('ai-creator-detect', 1);
    db.onerror = () => reject(db.error);
    db.onsuccess = () => {
      const request = db.result.transaction('reports').objectStore('reports').getAll();
      request.onsuccess = () => { db.result.close(); resolve(request.result); };
      request.onerror = () => reject(request.error);
    };
  }));
  assert.equal(saved.subjects[0].level, 4);
  assert.equal(saved.supplements.length, 1);
  assert.equal(Object.hasOwn(saved, 'evidence'), false);
  await page.evaluate(() => {
    const input = document.querySelector('#files');
    const data = new DataTransfer();
    data.items.add(new File(['fixture'], 'pending.jpg', { type: 'image/jpeg' }));
    input.files = data.files;
    input.dispatchEvent(new Event('change'));
    [...document.querySelectorAll('#report button')].find(button => button.textContent === '開始新分析').click();
  });
  assert.equal(await page.$eval('#pending', node => node.textContent), '');
  await page.click('nav [data-page=history]');
  await page.waitForSelector('#saved article button');
  await page.click('#saved article button');
  await page.$eval('#link', node => {
    node.value = 'https://www.instagram.com/another/';
    node.dispatchEvent(new Event('input'));
  });
  await page.click('#input button.primary');
  await page.waitForFunction(() => document.querySelector('#report h3')?.textContent.includes('@another · 未能判斷'));
  assert.match(await page.$eval('#report', node => node.textContent), /未能判斷/);
  await page.evaluate(() => new Promise((resolve, reject) => {
    const db = indexedDB.open('ai-creator-detect', 1);
    db.onerror = () => reject(db.error);
    db.onsuccess = () => {
      const transaction = db.result.transaction('reports', 'readwrite');
      transaction.oncomplete = () => { db.result.close(); resolve(); };
      transaction.onerror = () => reject(transaction.error);
      transaction.objectStore('reports').put({
        id: 'legacy', createdAt: Date.now(), version: 1,
        subjects: [{ title: '私隱測試個案' }],
        sources: [{ id: 'synthetic', name: 'private-file.jpg', category: 'profile',
          original: 'AI Creator\nprivate@example.org', corrected: 'AI Creator\nprivate note',
          lines: [{ text: 'private note', box: { x0: 0, y0: 0, x1: 1, y1: 1 } }] }],
      });
    };
  }));
  await page.click('nav [data-page=history]');
  await page.waitForFunction(() => [...document.querySelectorAll('#saved article h2')]
    .some(heading => heading.textContent === '私隱測試個案'));
  await page.evaluate(() => {
    [...document.querySelectorAll('#saved article')].find(card => card.querySelector('h2').textContent === '私隱測試個案')
      .querySelector('button').click();
    [...document.querySelectorAll('#report button')].find(button => button.textContent === '保存報告').click();
  });
  await page.waitForFunction(() => document.querySelector('#progress').textContent.includes('報告已保存'));
  const minimized = await page.evaluate(() => new Promise((resolve, reject) => {
    const db = indexedDB.open('ai-creator-detect', 1);
    db.onerror = () => reject(db.error);
    db.onsuccess = () => {
      const request = db.result.transaction('reports').objectStore('reports').get('legacy');
      request.onsuccess = () => { db.result.close(); resolve(request.result); };
      request.onerror = () => reject(request.error);
    };
  }));
  assert.match(JSON.stringify(minimized), /AI Creator/);
  assert.doesNotMatch(JSON.stringify(minimized), /private[- @]|"lines"|"corrected"/);
  const supplement = await page.evaluateHandle(() => [...document.querySelectorAll('#report details')].find(
    node => node.querySelector('summary')?.textContent === '補充證據'));
  await supplement.evaluate(node => { node.open = true; });
  for (const width of [320, 390, 430]) {
    await page.setViewport({ width, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), width + 'px 有橫向捲動');
  }
  async function clickText(selector, text) {
    await page.evaluate((selector, text) => {
      [...document.querySelectorAll(selector)].find(node => node.textContent === text).click();
    }, selector, text);
  }

  async function addProfile(handle) {
    await page.evaluate(async handle => {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 350;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 800, 350);
      ctx.fillStyle = 'black';
      ctx.font = '36px sans-serif';
      ctx.fillText('@' + handle, 20, 45);
      ctx.fillText('20 posts', 20, 110);
      ctx.fillText('100 followers', 20, 170);
      ctx.fillText('30 following', 20, 230);
      const data = new DataTransfer();
      data.items.add(new File([await new Promise(resolve => canvas.toBlob(resolve))], handle + '.png', { type: 'image/png' }));
      const input = document.querySelector('#files');
      input.files = data.files;
      input.dispatchEvent(new Event('change'));
      document.querySelector('#input').requestSubmit();
    }, handle);
    await page.waitForFunction(() => document.querySelector('#progress').textContent === '分析完成。', { timeout: 60000 });
    await page.evaluate(handle => {
      const editor = [...document.querySelectorAll('#report details')].find(node =>
        node.querySelector('summary')?.textContent.startsWith(handle + '.png'));
      const category = editor.querySelector('select');
      category.value = 'profile';
      category.dispatchEvent(new Event('change'));
    }, handle);
  }

  async function confirmProfile(handle) {
    await page.evaluate(handle => {
      const editor = [...document.querySelectorAll('#report details')].find(node =>
        node.querySelector('summary')?.textContent === '補充證據');
      editor.open = true;
      const input = editor.querySelector('input[placeholder="輸入 Instagram 帳號名稱"]');
      input.value = handle;
      input.dispatchEvent(new Event('input'));
      const checkbox = [...editor.querySelectorAll('label')].find(label =>
        label.textContent === '已對照截圖，確認帳號名稱正確').querySelector('input');
      checkbox.click();
    }, handle);
  }

  async function save() {
    await clickText('#report button', '保存報告');
    await page.waitForFunction(() => document.querySelector('#progress').textContent.includes('報告已保存'));
  }

  async function openSaved(handle) {
    await page.click('nav [data-page=history]');
    await page.waitForFunction(handle => [...document.querySelectorAll('#saved h2')]
      .some(node => node.textContent === '@' + handle), {}, handle);
    await page.evaluate(handle => [...document.querySelectorAll('#saved article')]
      .find(card => card.querySelector('h2').textContent === '@' + handle).querySelector('button').click(), handle);
  }

  await clickText('#report button', '開始新分析');
  await addProfile('alice');
  await confirmProfile('alice');
  await page.evaluate(() => {
    const form = [...document.querySelectorAll('#report details')].find(node =>
      node.querySelector('summary')?.textContent === '補充證據').querySelector('form');
    form.querySelector('select').value = 'creator';
    form.querySelector('select').dispatchEvent(new Event('change'));
    form.querySelector('input[type=url]').value = 'https://example.org/alice';
    form.querySelector('textarea').value = '此人物由 AI 生成';
    form.querySelector('input:not([type])').value = 'Alice';
    [...form.querySelectorAll('label')].find(label => label.textContent === '已核對來源、原文同所屬帳號')
      .querySelector('input').checked = true;
    form.requestSubmit();
  });
  await page.waitForFunction(() => document.querySelector('#report h3')?.textContent.includes('@alice · 較似 AI 生成'));
  await save();
  await openSaved('alice');
  await addProfile('bob');
  await page.evaluate(() => [...document.querySelectorAll('#report details')].find(node =>
    node.querySelector('summary')?.textContent.startsWith('圖片 1 ·')).querySelector('button.danger').click());
  await confirmProfile('bob');
  const blocked = await page.$eval('#report h3', node => node.textContent.startsWith('@alice ·'));
  if (blocked) {
    assert.match(await page.$eval('#report [role=status]', node => node.textContent), /開始新分析/);
    await clickText('#report button', '開始新分析');
    await addProfile('bob');
    await confirmProfile('bob');
  }
  await save();
  assert.match(await page.$eval('#report h3', node => node.textContent), /@bob · 未能判斷/);
  assert.equal(await page.$('#report a[href="https://example.org/alice"]'), null);
  await openSaved('alice');
  assert.match(await page.$eval('#report h3', node => node.textContent), /@alice · 較似 AI 生成/);
  assert.ok(await page.$('#report a[href="https://example.org/alice"]'));
  await openSaved('bob');
  assert.match(await page.$eval('#report h3', node => node.textContent), /@bob · 未能判斷/);
  console.log('Chrome 個案隔離、補充證據、重設及 IndexedDB 寫入通過。');
} finally {
  await browser.close();
}
