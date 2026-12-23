const { chromium } = require('playwright'); const assert = require('assert'); const path = require('path'); const fs = require('fs'); const http = require('http');
const root = path.resolve(__dirname, '..'), mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
// フォルダ保存（File System Access API／OPFS）は file:// では動かないので、静的ファイルを配る簡易サーバーで確かめる
const server = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0]));
  fs.readFile(f, (e, b) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', (mime[path.extname(f)] || 'text/plain') + '; charset=utf-8'); r.end(b); }); });
(async () => {
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 800 } });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.clock.install({ time: new Date(2026, 10, 30, 9, 0) });
  const url = 'http://127.0.0.1:' + server.address().port + '/';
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
  await page.reload(); await page.waitForSelector('#dlg[open]');
  assert.ok((await page.textContent('#dlg')).includes('果菜/トマト：-7'));
  await page.click('#dOk');
  const d = await page.evaluate(() => JSON.parse(localStorage.getItem('yamaki-stock-v1')));
  assert.equal(d.categories[0].items[0].stock, 3); assert.equal(d.deductedUntil, '2026-11-29');
  // 取り消し
  await menu('#btnUndo'); await page.click('#dOk');
  const d2 = await page.evaluate(() => JSON.parse(localStorage.getItem('yamaki-stock-v1')));
  assert.equal(d2.categories[0].items[0].stock, 10); assert.equal(d2.deductedUntil, '2026-11-27');
  // 取引先画面の表示
  await page.reload(); await page.waitForSelector('#dlg[open]'); await page.click('#dCancel');
  await page.click('[data-tab="partner"]'); await page.click('[data-p="A商店"]');
  await page.screenshot({ path: '/tmp/shot-partner.png' });
  // フォルダ未設定の間は赤い案内が出る（データがあるので取得は試みる）
  assert.ok(!(await page.locator('#bk').isHidden()) && (await page.textContent('#bkMsg')).includes('未設定'));
  assert.ok((await page.evaluate(() => Backup.listSnaps())).includes('2026-11-30'));
  // 在庫Excel（シート名＝カテゴリの2列形式）を取り込む
  const upload = (sel, books) => page.evaluate(({ sel, books }) => {   // books: [{name, sheets:{シート名:[[..]]}}]
    const dt = new DataTransfer();
    books.forEach(b => { const wb = XLSX.utils.book_new(); Object.entries(b.sheets).forEach(([n, rows]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), n));
      dt.items.add(new File([XLSX.write(wb, { bookType: 'xlsx', type: 'array' })], b.name)); });
    const i = document.querySelector(sel); i.files = dt.files; i.dispatchEvent(new Event('change'));
  }, { sel, books });
  await upload('#fileCsv', [{ name: '在庫.xlsx', sheets: { 果菜: [['商品名', '在庫数'], ['きゅうり S', 17], ['トマト L', 29]], 葉物: [['商品名', '在庫数'], ['ほうれん草', 21], ['小松菜', 'x']] } }]);
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('取り込みました'));
  assert.ok((await page.textContent('#status')).startsWith('3件') && (await page.textContent('#status')).includes('葉物 3行目'));
  const d4 = await page.evaluate(() => JSON.parse(localStorage.getItem('yamaki-stock-v1')));
  assert.equal(d4.categories.find(c => c.name === '果菜').items.find(i => i.name === 'きゅうり S').stock, 17);
  assert.equal(d4.categories.find(c => c.name === '葉物').items.find(i => i.name === 'ほうれん草').stock, 21);
  // 取引先Excel（シート名＝取引先名）。日付はExcelの日付セルでも文字でもよい
  await upload('#filePCsv', [{ name: '取引先.xlsx', sheets: { B商店: [['2026/11/30', '', ''], ['', '2026/12/03', '2026/12/04'], ['トマト', 6, ''], ['存在しない菜', 1, 2]] } }]);
  await page.waitForFunction(() => document.querySelector('#dlg').textContent.includes('取り込む内容'));
  const txt = await page.textContent('#dlg');
  assert.ok(txt.includes('B商店（新規）') && txt.includes('数量セル：1件') && txt.includes('存在しない菜'));
  await page.click('#dOk');
  const d3 = await page.evaluate(() => JSON.parse(localStorage.getItem('yamaki-stock-v1')));
  const pb = d3.partners.find(p => p.name === 'B商店');
  assert.deepEqual(pb.qty['果菜/トマト'], { '2026-12-03': 6 }); assert.deepEqual(pb.items, ['果菜/トマト']);
  // CSV系のUIは無い
  assert.equal(await page.locator('#btnExport').count(), 0);

  await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('yamaki-stock-v1')); d.deductedUntil = '2026-11-29'; localStorage.setItem('yamaki-stock-v1', JSON.stringify(d)); });   // 引き落とし確認を出さない
  // ---- 自動バックアップ（B：フォルダ。テストでは本物のフォルダ代わりにブラウザ内のOPFSを使う） ----
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory(); try { await root.removeEntry('bk', { recursive: true }); } catch (e) { }
    const dir = await root.getDirectoryHandle('bk', { create: true });
    const put = async (d, n) => { const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write('x'); await w.close(); };
    await put(dir, 'memo.txt');
    for (const [day, names] of [['2026-10-01', ['在庫_2026-10-01.xlsx', '取引先_2026-10-01.xlsx']], ['2026-10-02', ['在庫_2026-10-02.xlsx', 'メモ.txt']], ['2026-11-10', ['在庫_2026-11-10.xlsx']]]) {
      const d = await dir.getDirectoryHandle(day, { create: true }); for (const n of names) await put(d, n); }
    await dir.getDirectoryHandle('資料', { create: true });
    window.showDirectoryPicker = async () => dir;
  });
  await menu('#btnFolder');
  await page.waitForFunction(() => document.querySelector('#bk').hidden && document.querySelector('#status').textContent.includes('バックアップを保存'));
  const list = () => page.evaluate(async () => { const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('bk'); const o = [];
    for await (const [n, h] of dir.entries()) { if (h.kind === 'file') o.push(n); else { o.push(n + '/'); for await (const [f] of h.entries()) o.push(n + '/' + f); } } return o.sort(); });
  // 今日は日付フォルダの中に2ファイル。31日より古い日付フォルダは消え、他のファイルが残る古いフォルダと、日付以外のものは残る
  assert.deepEqual(await list(), ['2026-10-02/', '2026-10-02/メモ.txt', '2026-11-10/', '2026-11-10/在庫_2026-11-10.xlsx', '2026-11-30/', '2026-11-30/在庫_2026-11-30.xlsx', '2026-11-30/取引先_2026-11-30.xlsx', 'memo.txt', '資料/'].sort());
  const bytes = name => page.evaluate(async n => { const d0 = await (await navigator.storage.getDirectory()).getDirectoryHandle('bk'); const [a, b] = n.split('/'); const d = b ? await d0.getDirectoryHandle(a) : d0; return [...new Uint8Array(await (await (await d.getFileHandle(b || a)).getFile()).arrayBuffer())]; }, name);
  // ブックの中身：在庫は1シート、取引先は取引先ごとに1シート
  const sheets = await page.evaluate(async ([a, b]) => { const r = x => XLSX.read(new Uint8Array(x), { type: 'array' });
    const s = r(a), p = r(b); return { s: s.SheetNames, p: p.SheetNames, sr: XLSX.utils.sheet_to_json(s.Sheets['在庫'], { header: 1 }) }; }, [await bytes('2026-11-30/在庫_2026-11-30.xlsx'), await bytes('2026-11-30/取引先_2026-11-30.xlsx')]);
  assert.deepEqual(sheets.s, ['在庫']); assert.deepEqual(sheets.p.sort(), ['A商店', 'B商店']); assert.deepEqual(sheets.sr[0], ['カテゴリ', '商品名', '在庫数']);
  // 同じ日は2回目を取らない（更新を押してもファイルは書き直されない）
  const mtime = n => page.evaluate(async n => { const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('bk')).getDirectoryHandle(n.split('/')[0]); return (await (await dir.getFileHandle(n.split('/')[1])).getFile()).lastModified; }, n);
  const m0 = await mtime('2026-11-30/在庫_2026-11-30.xlsx'); await page.waitForTimeout(50);
  await page.click('#btnRefresh'); await page.waitForFunction(() => document.querySelector('#status').textContent.includes('更新しました'));
  assert.equal(await mtime('2026-11-30/在庫_2026-11-30.xlsx'), m0);
  // 書き出したExcelを、消去後に取り込んで復元できる（在庫と取引先は別ファイル）
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('yamaki-stock-v1')));
  await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('yamaki-stock-v1')); d.categories.forEach(c => c.items.forEach(i => i.stock = 0)); d.partners = [];
    localStorage.setItem('yamaki-stock-v1', JSON.stringify(d)); });
  await page.click('#btnRefresh'); await page.waitForFunction(() => document.querySelector('#status').textContent.includes('更新しました'));
  const feed = (sel, name) => bytes(name).then(b => page.evaluate(({ sel, name, b }) => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(b)], name)); const i = document.querySelector(sel); i.files = dt.files; i.dispatchEvent(new Event('change')); }, { sel, name, b }));
  await feed('#fileCsv', '2026-11-30/在庫_2026-11-30.xlsx');
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('取り込みました'));
  await feed('#filePCsv', '2026-11-30/取引先_2026-11-30.xlsx');
  await page.waitForFunction(() => document.querySelector('#dlg').textContent.includes('取り込む内容'));
  await page.click('#dOk');
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('yamaki-stock-v1')));
  assert.deepEqual(after.categories, before.categories);
  for (const p of before.partners) { const q = after.partners.find(x => x.name === p.name); assert.ok(q, p.name);
    assert.deepEqual(q.items, p.items);
    for (const k of Object.keys(p.qty)) for (const [dt, n] of Object.entries(p.qty[k])) if (n > 0 && dt >= '2026-12-03') assert.equal((q.qty[k] || {})[dt], n, p.name + k + dt); }
  // C：ブラウザ内の履歴から戻す
  const snap = JSON.parse(await page.evaluate(() => Backup.getSnap('2026-11-30')));
  await menu('#btnRestore'); await page.selectOption('#rd', '2026-11-30'); await page.click('#dOk');
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('に戻しました'));
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('yamaki-stock-v1'))), snap);
  // 翌日になったら改めて取る
  const settle = async () => { await page.waitForTimeout(800); if (await page.locator('#dlg[open]').count()) await page.click('#dCancel'); };
  await page.clock.setSystemTime(new Date(2026, 11, 1, 9, 0));
  await page.click('#btnRefresh'); await settle();
  assert.ok((await list()).includes('2026-12-01/在庫_2026-12-01.xlsx') && (await list()).includes('2026-12-01/取引先_2026-12-01.xlsx'));
  assert.deepEqual(await page.evaluate(() => Backup.listSnaps()), ['2026-12-01', '2026-11-30']);
  // 30日より古い履歴は自動で消える（境界の11-02は残る）
  await page.evaluate(async () => { for (const d of ['2026-10-31', '2026-11-01', '2026-11-02']) await new Promise(r => { const q = indexedDB.open('yamaki-stock-backup'); q.onsuccess = () => { const t = q.result.transaction('snaps', 'readwrite'); t.objectStore('snaps').put('{}', d); t.oncomplete = r; }; }); });
  await page.clock.setSystemTime(new Date(2026, 11, 2, 9, 0)); await page.click('#btnRefresh'); await settle();
  assert.deepEqual(await page.evaluate(() => Backup.listSnaps()), ['2026-12-02', '2026-12-01', '2026-11-30', '2026-11-02']);
  assert.ok((await list()).includes('2026-12-02/在庫_2026-12-02.xlsx') && (await list()).includes('2026-11-10/在庫_2026-11-10.xlsx'));   // 12-02の30日前は11-02。11-10は残る
  // 更新ボタン：別タブでの変更（localStorage直接書き換え）を読み直して反映する
  assert.equal(await page.locator('#btnImport').count(), 0);
  await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('yamaki-stock-v1')); d.categories[0].items[0].stock = 77;
    localStorage.setItem('yamaki-stock-v1', JSON.stringify(d)); });
  await page.click('[data-tab="inventory"]'); await page.click('[data-cat="果菜"]');
  await page.click('#btnRefresh');
  assert.equal(await page.locator('.stock').first().inputValue(), '77');
  assert.deepEqual(errs, []);
  await b.close(); server.close(); console.log('e2e ok');
})().catch(e => { console.error(e); process.exit(1); });
