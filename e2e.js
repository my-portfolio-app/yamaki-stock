const { chromium } = require('playwright'); const assert = require('assert'); const path = require('path');
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 800 } });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.clock.install({ time: new Date(2026, 10, 30, 9, 0) });
  const url = 'file://' + path.resolve(__dirname, '../index.html');
  await page.goto(url);
  // 商品追加
  await page.click('[data-cat="果菜"]'); await page.click('#addItem');
  await page.fill('#v', 'トマト'); await page.fill('#s', '10'); await page.click('#dOk');
  assert.equal(await page.locator('tr[data-i] td').first().textContent(), 'トマト');
  // 取引先追加→商品追加→数量
  await page.click('[data-tab="partner"]'); await page.click('#addPartner'); await page.fill('#v', 'A商店'); await page.click('#dOk');
  await page.click('#addPItem'); await page.click('#dOk');
  await page.click('[data-m="2026-12"]');
  await page.locator('input.qty[data-d="2026-12-01"]').fill('15'); await page.locator('input.qty[data-d="2026-12-01"]').blur();
  await page.locator('input.qty[data-d="2026-12-02"]').fill('abc').catch(() => {});
  // 総数管理
  await page.click('[data-p="総数管理"]'); await page.locator('summary').first().click();
  assert.equal((await page.locator('td.num').allTextContents()).includes('15'), true);
  // 在庫タブ：総数15・差引-5・赤
  await page.click('[data-tab="inventory"]'); await page.click('[data-cat="果菜"]');
  assert.equal(await page.locator('td.t').textContent(), '15'); assert.equal(await page.locator('td.d').textContent(), '-5');
  assert.ok(await page.locator('tr.neg').count() === 1); assert.ok(await page.locator('[data-cat="果菜"].neg').count() === 1);
  // 不正入力
  await page.fill('.stock', '-3'); await page.locator('.stock').blur();
  assert.ok((await page.textContent('#status')).includes('整数')); assert.ok(await page.locator('.stock.bad').count() === 1);
  await page.screenshot({ path: '/tmp/shot-inventory.png' });
  // 引き落とし：データを加工して2日前を処理済みにし、昨日(11/29)分の数量を入れる→再読込
  await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('yamaki-stock-v1')); d.deductedUntil = '2026-11-27';
    d.partners[0].qty['果菜/トマト'] = { '2026-11-28': 4, '2026-11-29': 3, '2026-12-01': 15 }; d.categories[0].items[0].stock = 10;
    localStorage.setItem('yamaki-stock-v1', JSON.stringify(d)); });
  await page.reload();
  assert.ok((await page.textContent('#dlg')).includes('果菜/トマト：-7'));
  await page.click('#dOk');
  const d = await page.evaluate(() => JSON.parse(localStorage.getItem('yamaki-stock-v1')));
  assert.equal(d.categories[0].items[0].stock, 3); assert.equal(d.deductedUntil, '2026-11-29');
  // 取り消し
  await page.click('#btnUndo'); await page.click('#dOk');
  const d2 = await page.evaluate(() => JSON.parse(localStorage.getItem('yamaki-stock-v1')));
  assert.equal(d2.categories[0].items[0].stock, 10); assert.equal(d2.deductedUntil, '2026-11-27');
  // 取引先画面の表示
  await page.reload(); await page.click('#dCancel');
  await page.click('[data-tab="partner"]'); await page.click('[data-p="A商店"]');
  await page.screenshot({ path: '/tmp/shot-partner.png' });
  // 取引先CSV取込
  await page.evaluate(() => { // 日本語のファイル名はブラウザ内でFileを作って渡す
    const f = new File(['2026/11/30,,\n2026/12,2026/12/03,2026/12/04\nトマト,6,\n存在しない菜,1,2\n'], 'B商店.csv');
    const dt = new DataTransfer(); dt.items.add(f); const i = document.querySelector('#filePCsv'); i.files = dt.files; i.dispatchEvent(new Event('change'));
  });
  await page.waitForFunction(() => document.querySelector('#dlg').textContent.includes('取り込む内容'));
  const txt = await page.textContent('#dlg');
  assert.ok(txt.includes('B商店（新規）') && txt.includes('数量セル：1件') && txt.includes('存在しない菜'));
  await page.click('#dOk');
  const d3 = await page.evaluate(() => JSON.parse(localStorage.getItem('yamaki-stock-v1')));
  const pb = d3.partners.find(p => p.name === 'B商店');
  assert.deepEqual(pb.qty['果菜/トマト'], { '2026-12-03': 6 }); assert.deepEqual(pb.items, ['果菜/トマト']);
  assert.deepEqual(errs, []);
  await b.close(); console.log('e2e ok');
})().catch(e => { console.error(e); process.exit(1); });
