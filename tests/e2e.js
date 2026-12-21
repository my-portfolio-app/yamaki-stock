const { chromium } = require('playwright'); const assert = require('assert'); const path = require('path');
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 800 } });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.clock.install({ time: new Date(2026, 10, 30, 9, 0) });
  const url = 'file://' + path.resolve(__dirname, '../index.html');
  const menu = async id => { await page.evaluate(() => { document.querySelector('#dataMenu').open = true; }); await page.click(id); };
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
  await page.click('[data-p="総数管理"]'); await page.click('[data-tc="果菜"]'); assert.equal(await page.locator('details:not(.menu)').count(), 0);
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
  await menu('#btnUndo'); await page.click('#dOk');
  const d2 = await page.evaluate(() => JSON.parse(localStorage.getItem('yamaki-stock-v1')));
  assert.equal(d2.categories[0].items[0].stock, 10); assert.equal(d2.deductedUntil, '2026-11-27');
  // 取引先画面の表示
  await page.reload(); await page.click('#dCancel');
  await page.click('[data-tab="partner"]'); await page.click('[data-p="A商店"]');
  await page.screenshot({ path: '/tmp/shot-partner.png' });
  // 在庫CSV（旧シート1枚ずつの2列形式。カテゴリはファイル名）
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['商品名,在庫数\nきゅうり S,17\nトマト L,29\n'], '果菜.csv'));
    dt.items.add(new File(['商品名,在庫数\nほうれん草,21\n小松菜,x\n'], '葉物.csv'));
    const i = document.querySelector('#fileCsv'); i.files = dt.files; i.dispatchEvent(new Event('change'));
  });
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('取り込みました'));
  assert.ok((await page.textContent('#status')).startsWith('3件') && (await page.textContent('#status')).includes('葉物 3行目'));
  const d4 = await page.evaluate(() => JSON.parse(localStorage.getItem('yamaki-stock-v1')));
  assert.equal(d4.categories.find(c => c.name === '果菜').items.find(i => i.name === 'きゅうり S').stock, 17);
  assert.equal(d4.categories.find(c => c.name === '葉物').items.find(i => i.name === 'ほうれん草').stock, 21);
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
  // CSV書き出し→全消去→2つのCSV取込で復元できる
  const dls = []; page.on('download', d => dls.push(d));
  await page.evaluate(() => { window.__dl = []; const o = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dl.push(this.download); return o.call(this); }; });
  await menu('#btnExport'); await page.waitForTimeout(1500);
  const names = await page.evaluate(() => window.__dl);
  assert.ok(dls.length >= 2);
  const files = [];
  for (const d of dls) { const fs = require('fs'); const path = await d.path(); files.push({ name: names[files.length], text: fs.readFileSync(path, 'utf8') }); }
  assert.ok(files.some(f => f.name.startsWith('在庫_')) && files.some(f => f.name === 'B商店.csv'));
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('yamaki-stock-v1')));
  await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('yamaki-stock-v1')); d.categories.forEach(c => c.items.forEach(i => i.stock = 0)); d.partners = [];
    localStorage.setItem('yamaki-stock-v1', JSON.stringify(d)); });
  await page.evaluate(fs => { const mk = (sel, list) => { const dt = new DataTransfer(); list.forEach(f => dt.items.add(new File([f.text], f.name))); const i = document.querySelector(sel); i.files = dt.files; i.dispatchEvent(new Event('change')); };
    mk('#fileCsv', fs.filter(f => f.name.startsWith('在庫_'))); }, files);
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('取り込みました'));
  await page.evaluate(fs => { const dt = new DataTransfer(); fs.filter(f => !f.name.startsWith('在庫_')).forEach(f => dt.items.add(new File([f.text], f.name))); const i = document.querySelector('#filePCsv'); i.files = dt.files; i.dispatchEvent(new Event('change')); }, files);
  await page.waitForFunction(() => document.querySelector('#dlg').textContent.includes('取り込む内容'));
  await page.click('#dOk');
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('yamaki-stock-v1')));
  assert.deepEqual(after.categories, before.categories);
  for (const p of before.partners) { const q = after.partners.find(x => x.name === p.name); assert.ok(q, p.name);
    for (const k of Object.keys(p.qty)) for (const [dt, n] of Object.entries(p.qty[k])) if (n > 0 && dt >= '2026-12-03') assert.equal((q.qty[k] || {})[dt], n, p.name + k + dt); }
  // 更新ボタン：別タブでの変更（localStorage直接書き換え）を読み直して反映する
  assert.equal(await page.locator('#btnImport').count(), 0);
  await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('yamaki-stock-v1')); d.categories[0].items[0].stock = 77;
    localStorage.setItem('yamaki-stock-v1', JSON.stringify(d)); });
  await page.click('[data-tab="inventory"]'); await page.click('[data-cat="果菜"]');
  await page.click('#btnRefresh');
  assert.equal(await page.locator('.stock').first().inputValue(), '77');
  assert.deepEqual(errs, []);
  await b.close(); console.log('e2e ok');
})().catch(e => { console.error(e); process.exit(1); });
