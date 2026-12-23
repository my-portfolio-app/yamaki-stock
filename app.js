(function () {
  const L = Logic;
  const KEY = 'yamaki-stock-v1', UNDO_KEY = 'yamaki-stock-undo';
  const DEFAULT_CATS = ['果菜', '大野菜', '葉物', '洋菜', '根菜', '小物', '菌茸', '芋玉', '果物'];
  const $ = s => document.querySelector(s);
  const WD = ['日', '月', '火', '水', '木', '金', '土'];

  // ---------- データ ----------
  let data = load();
  let ui = { tab: 'inventory', cat: null, partner: '総数管理', month: null, tcat: null };

  function blank() { return { categories: DEFAULT_CATS.map(n => ({ name: n, items: [] })), partners: [], deductedUntil: null }; }
  function load() {
    try { const s = localStorage.getItem(KEY); if (s) return JSON.parse(s); } catch (e) { }
    return blank();
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); return true; }
    catch (e) { say('保存できませんでした：' + e.message, true); return false; }
  }
  let timer;
  function say(msg, err) {
    const el = $('#status'); el.textContent = msg; el.className = err ? 'err' : 'ok';
    clearTimeout(timer); if (!err) timer = setTimeout(() => { el.textContent = ''; el.className = ''; }, 3000);
  }
  const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
  const per = () => L.period(today());
  const keyOf = (c, it) => c + '/' + it.name;
  const total = key => L.totalFor(data.partners, key, per().start, per().end);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const toInt = v => /^\d+$/.test(String(v).trim()) ? Number(v) : null;
  const allKeys = () => data.categories.flatMap(c => c.items.map(it => keyOf(c.name, it)));
  const catNeg = c => c.items.some(it => it.stock - total(keyOf(c.name, it)) < 0);

  // ---------- ダイアログ ----------
  function ask(html, onOk) {
    const dlg = $('#dlg'); dlg.innerHTML = html + '<div class="row"><button id="dCancel" type="button">キャンセル</button><button id="dOk" type="button">OK</button></div>';
    $('#dCancel').onclick = () => dlg.close();
    $('#dOk').onclick = () => { if (onOk() !== false) dlg.close(); };
    dlg.showModal();
  }

  // ---------- 引き落とし（起動時） ----------
  function runDeduction() {
    const r = L.pendingDeduction(data, today());
    if (r.init) { data.deductedUntil = r.yesterday; save(); return; }
    if (!r.days.length) return;
    const lines = Object.entries(r.byItem).map(([k, n]) => `${k}：-${n}`);
    if (!lines.length) { data.deductedUntil = r.yesterday; save(); return; }
    ask(`<b>${r.days[0]}〜${r.yesterday}（${r.days.length}日分）の在庫を引きます</b><pre>${esc(lines.join('\n'))}</pre><p>引いた後は「直前の引き落としを取り消す」で戻せます。</p>`, () => {
      const snap = { stocks: {}, until: data.deductedUntil };
      data.categories.forEach(c => c.items.forEach(it => { snap.stocks[keyOf(c.name, it)] = it.stock; }));
      try { localStorage.setItem(UNDO_KEY, JSON.stringify(snap)); } catch (e) { }
      data.categories.forEach(c => c.items.forEach(it => { it.stock -= (r.byItem[keyOf(c.name, it)] || 0); }));
      data.deductedUntil = r.yesterday; save(); render(); say('在庫を引きました');
    });
  }
  function undoDeduction() {
    let snap; try { snap = JSON.parse(localStorage.getItem(UNDO_KEY)); } catch (e) { }
    if (!snap) return say('取り消せる引き落としがありません', true);
    ask('直前の引き落としを取り消し、在庫数を引く前に戻します。', () => {
      data.categories.forEach(c => c.items.forEach(it => { const k = keyOf(c.name, it); if (k in snap.stocks) it.stock = snap.stocks[k]; }));
      data.deductedUntil = snap.until; localStorage.removeItem(UNDO_KEY);
      save(); render(); say('取り消しました（次回起動時に再び引く確認が出ます）');
    });
  }

  // ---------- 在庫管理タブ ----------
  function renderInventory() {
    if (!data.categories.some(c => c.name === ui.cat)) ui.cat = data.categories[0] && data.categories[0].name;
    const cat = data.categories.find(c => c.name === ui.cat);
    let h = '<div class="tabs">' + data.categories.map(c =>
      `<button data-cat="${esc(c.name)}" class="${c.name === ui.cat ? 'active ' : ''}${catNeg(c) ? 'neg' : ''}">${esc(c.name)}</button>`).join('') +
      '<button id="addCat" class="ghost">＋ カテゴリ追加</button></div>';
    if (cat) {
      h += `<div class="bar"><button id="addItem" class="primary">＋ 商品を追加</button><button id="delCat" class="danger">このカテゴリを削除</button></div>`;
      const row = (it, i) => {
        const t = total(keyOf(cat.name, it)), d = it.stock - t;
        return `<tr data-i="${i}" class="${d < 0 ? 'neg' : ''}"><td>${esc(it.name)}</td>
          <td class="num"><input type="number" class="stock" min="0" step="1" value="${it.stock}"></td>
          <td class="num t">${t}</td><td class="num d">${d}</td><td><button class="del danger sm">削除</button></td></tr>`;
      };
      const head = '<tr><th>商品名</th><th class="num">在庫数</th><th class="num">総数</th><th class="num">差引</th><th></th></tr>';
      const idx = cat.items.map((_, i) => i), cols = cat.items.length >= 10 ? 2 : 1, per2 = Math.ceil(idx.length / cols);
      h += '<div class="cols">';
      for (let c = 0; c < cols; c++) h += `<table>${head}` + idx.slice(c * per2, (c + 1) * per2).map(i => row(cat.items[i], i)).join('') + '</table>';
      h += '</div>';
    }
    $('#view').innerHTML = h;
    document.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { ui.cat = b.dataset.cat; render(); });
    $('#addCat').onclick = () => ask('<label>カテゴリ名<input id="v" type="text"></label>', () => {
      const n = $('#v').value.trim();
      if (!n) return false;
      if (n.includes('/')) { say('「/」は使えません', true); return false; }
      if (data.categories.some(c => c.name === n)) { say('同じ名前があります', true); return false; }
      data.categories.push({ name: n, items: [] }); ui.cat = n; save(); render();
    });
    if (!cat) return;
    $('#delCat').onclick = () => ask(`カテゴリ「${esc(cat.name)}」とその商品を削除します。取引先の数量も消えます。`, () => {
      cat.items.forEach(it => removeItemEverywhere(keyOf(cat.name, it)));
      data.categories = data.categories.filter(c => c !== cat); save(); render();
    });
    $('#addItem').onclick = () => ask('<label>商品名<input id="v" type="text"></label><label>在庫数<input id="s" type="number" min="0" step="1" value="0"></label>', () => {
      const n = $('#v').value.trim(), s = toInt($('#s').value);
      if (!n) return false;
      if (n.includes('/')) { say('「/」は使えません', true); return false; }
      if (s === null) { say('在庫数は0以上の整数で入力してください', true); return false; }
      if (cat.items.some(it => it.name === n)) { say('同じ商品名があります', true); return false; }
      cat.items.push({ name: n, stock: s }); save(); render();
    });
    document.querySelectorAll('tr[data-i]').forEach(tr => {
      const it = cat.items[tr.dataset.i], inp = tr.querySelector('.stock');
      inp.onchange = () => {
        const v = toInt(inp.value);
        if (v === null) { inp.classList.add('bad'); say(`「${it.name}」の在庫数は0以上の整数で入力してください`, true); return; }
        inp.classList.remove('bad'); it.stock = v; save();
        const d = v - total(keyOf(cat.name, it)); tr.querySelector('.d').textContent = d; tr.classList.toggle('neg', d < 0);
        document.querySelector(`[data-cat="${CSS.escape(cat.name)}"]`).classList.toggle('neg', catNeg(cat));
        say('保存しました');
      };
      tr.querySelector('.del').onclick = () => ask(`「${esc(it.name)}」を削除します。取引先の数量も消えます。`, () => {
        removeItemEverywhere(keyOf(cat.name, it)); cat.items.splice(tr.dataset.i, 1); save(); render();
      });
    });
  }
  function removeItemEverywhere(key) {
    data.partners.forEach(p => { p.items = p.items.filter(k => k !== key); delete p.qty[key]; });
  }

  // ---------- 取引先一覧タブ ----------
  function dateHead(s) {
    const d = L.parse(s), w = d.getDay(), hol = L.holidayName(s);
    const cls = (w === 0 || hol) ? 'sun' : w === 6 ? 'sat' : '';
    return { cls, label: `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}（${WD[w]}${hol ? '・祝' : ''}）` };
  }
  function renderPartner() {
    const months = L.monthsOf(per());
    if (!months.includes(ui.month)) ui.month = months[0];
    const names = ['総数管理'].concat(data.partners.map(p => p.name));
    if (!names.includes(ui.partner)) ui.partner = '総数管理';
    const isTotal = ui.partner === '総数管理';
    const partner = data.partners.find(p => p.name === ui.partner);
    const dates = L.datesBetween(per().start, per().end).filter(d => d.startsWith(ui.month));

    let h = '<div class="bar"><button id="addPartner" class="primary">＋ 取引先を追加</button>' +
      (isTotal ? '' : '<button id="addPItem" class="primary">＋ 商品を追加</button><button id="delPartner" class="danger">この取引先を削除</button>') + '</div>';
    h += '<div class="tabs pills">' + names.map(n => `<button data-p="${esc(n)}" class="${n === ui.partner ? 'active' : ''}">${esc(n)}</button>`).join('') + '</div>';
    h += '<div class="tabs seg">' + months.map(m => `<button data-m="${m}" class="${m === ui.month ? 'active' : ''}">${m.slice(0, 4)}年${Number(m.slice(5))}月</button>`).join('') + '</div>';

    const head = '<tr><th>商品名</th>' + dates.map(d => { const x = dateHead(d); return `<th class="${x.cls}">${x.label}</th>`; }).join('') + '</tr>';
    const colCls = d => { const w = L.parse(d).getDay(); return (w === 0 || L.holidayName(d)) ? 'sun' : w === 6 ? 'sat' : ''; };
    if (isTotal) {
      if (!data.categories.some(c => c.name === ui.tcat)) ui.tcat = data.categories[0] && data.categories[0].name;
      h += '<div class="tabs pills">' + data.categories.map(c => `<button data-tc="${esc(c.name)}" class="${c.name === ui.tcat ? 'active' : ''}">${esc(c.name)}</button>`).join('') + '</div>';
      const c = data.categories.find(x => x.name === ui.tcat);
      if (c) h += `<div class="scroll"><table>${head}` + c.items.map(it =>
        `<tr><td>${esc(it.name)}</td>` + dates.map(d => { const n = L.dayTotal(data.partners, keyOf(c.name, it), d); return `<td class="num ${colCls(d)}">${n || ''}</td>`; }).join('') + '</tr>').join('') + '</table></div>';
    } else {
      const order = k => allKeys().indexOf(k);
      const items = partner.items.slice().sort((a, b) => order(a) - order(b));
      h += `<div class="scroll"><table>${head}` + items.map(k =>
        `<tr data-k="${esc(k)}"><td>${esc(k.replace('/', '　'))}</td>` + dates.map(d => {
          const n = (partner.qty[k] || {})[d];
          return `<td class="${colCls(d)}"><input type="number" class="qty" min="0" step="1" data-d="${d}" value="${n || ''}"></td>`;
        }).join('') + '</tr>').join('') + '</table></div>';
      if (!items.length) h += '<p>商品がありません。「＋商品を追加」で、在庫管理にある商品を選んでください。</p>';
    }
    $('#view').innerHTML = h;
    document.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { ui.partner = b.dataset.p; render(); });
    document.querySelectorAll('[data-tc]').forEach(b => b.onclick = () => { ui.tcat = b.dataset.tc; render(); });
    document.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { ui.month = b.dataset.m; render(); });
    $('#addPartner').onclick = () => ask('<label>取引先名<input id="v" type="text"></label>', () => {
      const n = $('#v').value.trim();
      if (!n) return false;
      if (n === '総数管理' || data.partners.some(p => p.name === n)) { say('同じ名前があります', true); return false; }
      data.partners.push({ name: n, items: [], qty: {} }); ui.partner = n; save(); render();
    });
    if (isTotal) return;
    $('#delPartner').onclick = () => ask(`取引先「${esc(partner.name)}」を削除します。数量も消えます。`, () => {
      data.partners = data.partners.filter(p => p !== partner); ui.partner = '総数管理'; save(); render();
    });
    $('#addPItem').onclick = () => {
      const cats = data.categories.filter(c => c.items.some(it => !partner.items.includes(keyOf(c.name, it))));
      if (!cats.length) return say('追加できる商品がありません（在庫管理に商品を追加してください）', true);
      ask('<label>カテゴリ<select id="c">' + cats.map(c => `<option>${esc(c.name)}</option>`).join('') + '</select></label><label>商品<select id="i"></select></label>', () => {
        const k = $('#c').value + '/' + $('#i').value; partner.items.push(k); partner.qty[k] = partner.qty[k] || {}; save(); render();
      });
      const fill = () => { const c = data.categories.find(x => x.name === $('#c').value);
        $('#i').innerHTML = c.items.filter(it => !partner.items.includes(keyOf(c.name, it))).map(it => `<option>${esc(it.name)}</option>`).join(''); };
      $('#c').onchange = fill; fill();
    };
    document.querySelectorAll('input.qty').forEach(inp => inp.onchange = () => {
      const k = inp.closest('tr').dataset.k, d = inp.dataset.d, raw = inp.value.trim();
      const v = raw === '' ? 0 : toInt(raw);
      if (v === null) { inp.classList.add('bad'); say('数量は0以上の整数で入力してください', true); return; }
      inp.classList.remove('bad');
      partner.qty[k] = partner.qty[k] || {};
      if (v) partner.qty[k][d] = v; else delete partner.qty[k][d];
      save();
    });
  }

  // ---------- Excelの書き出し（自動バックアップ用）と取込 ----------
  // 在庫ブック：「在庫」シート（カテゴリ,商品名,在庫数）／取引先ブック：取引先ごとに1シート（月ごとのブロック）
  const sheetName = (name, used) => {
    let s = String(name).replace(/[\\/?*\[\]:]/g, '_').slice(0, 31) || '_', n = s, i = 2;
    while (used.has(n.toLowerCase())) n = s.slice(0, 31 - String(i).length - 1) + '_' + i++;
    used.add(n.toLowerCase()); return n;
  };
  const toBytes = wb => new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array' }));
  function stockBook() {
    const rows = [['カテゴリ', '商品名', '在庫数']];
    data.categories.forEach(c => c.items.forEach(it => rows.push([c.name, it.name, it.stock])));
    const ws = XLSX.utils.aoa_to_sheet(rows); ws['!cols'] = [{ wch: 12 }, { wch: 28 }, { wch: 10 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, '在庫'); return wb;
  }
  function partnerBook() {
    const wb = XLSX.utils.book_new(), used = new Set(), months = L.monthsOf(per());
    data.partners.forEach(p => {
      const rows = [];
      months.forEach(m => {
        const ds = L.datesBetween(per().start, per().end).filter(d => d.startsWith(m));
        if (rows.length) rows.push([]);
        rows.push(['', ...ds]);
        p.items.forEach(k => rows.push([k.slice(k.indexOf('/') + 1), ...ds.map(d => { const q = (p.qty[k] || {})[d]; return q ? q : ''; })]));
      });
      const ws = XLSX.utils.aoa_to_sheet(rows); ws['!cols'] = [{ wch: 28 }];
      XLSX.utils.book_append_sheet(wb, ws, sheetName(p.name, used));
    });
    if (!wb.SheetNames.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([]), '取引先なし');
    return wb;
  }
  // Excelの各シートを、これまでのCSV取込と同じ処理に渡せる行（文字列）にする
  const sheetsOf = f => f.arrayBuffer().then(buf => {
    const wb = XLSX.read(buf, { type: 'array', cellDates: true });
    return wb.SheetNames.map(n => ({ file: f.name, sheet: n, csv: XLSX.utils.sheet_to_csv(wb.Sheets[n], { dateNF: 'yyyy-mm-dd', blankrows: true }) }));
  });
  const readBooks = files => Promise.all(files.map(sheetsOf)).then(a => a.flat());

  // 在庫Excel：「カテゴリ,商品名,在庫数」の3列。2列（商品名,在庫数）のシートはシート名をカテゴリにする。複数ファイル可
  $('#btnCsv').onclick = () => $('#fileCsv').click();
  $('#fileCsv').onchange = e => {
    const files = [...e.target.files]; if (!files.length) return;
    const reads = readBooks(files);
    e.target.value = '';
    reads.then(list => {
      let n = 0; const bad = [];
      list.forEach(({ sheet, csv }) => L.parseCsv(csv).forEach((r, i) => {
        const cells = r.map(x => String(x).trim());
        if (cells.every(x => !x)) return;
        const three = cells.length >= 3 && cells[2] !== '';
        const c = three ? cells[0] : sheet, name = three ? cells[1] : cells[0], v = toInt(three ? cells[2] : (cells[1] || ''));
        if (!c || !name || name.includes('/') || c.includes('/')) { if (i > 0) bad.push(`${sheet} ${i + 1}行目`); return; }
        if (v === null) { if (i > 0) bad.push(`${sheet} ${i + 1}行目`); return; }   // 見出し行は読み飛ばす
        let cat = data.categories.find(x => x.name === c);
        if (!cat) { cat = { name: c, items: [] }; data.categories.push(cat); }
        const it = cat.items.find(x => x.name === name);
        if (it) it.stock = v; else cat.items.push({ name, stock: v });
        n++;
      }));
      save(); render();
      say(`${n}件を取り込みました` + (bad.length ? `（読み飛ばし：${bad.slice(0, 5).join('、')}${bad.length > 5 ? '…' : ''}）` : ''), bad.length > 0 || n === 0);
    }).catch(err => say('読み込めませんでした：' + err.message, true));
  };
  // 取引先Excel：シート名＝取引先名。1つのブックに複数シートも、複数ファイルもまとめて取り込める
  $('#btnPCsv').onclick = () => $('#filePCsv').click();
  $('#filePCsv').onchange = e => {
    const files = [...e.target.files]; if (!files.length) return;
    const reads = readBooks(files).then(list => list.map(s => ({ name: s.sheet.trim(), res: L.parsePartnerCsv(s.csv) })));
    e.target.value = '';
    reads.then(list => {
      const plans = [];
      list.forEach(({ name, res }) => {
        if (name.includes('総数管理')) { plans.push({ name, skip: '総数管理は自動集計のため取り込みません' }); return; }
        const byName = {}; data.categories.forEach(c => c.items.forEach(it => (byName[it.name] = byName[it.name] || []).push(keyOf(c.name, it))));
        const cells = [], missing = new Set(), dup = new Set(), keys = [];
        res.items.forEach(n => { const ks = byName[n]; if (ks && ks.length === 1) keys.push(ks[0]); else if (!res.cells.some(c => c.name === n)) (ks ? dup : missing).add(n); });
        res.cells.forEach(c => {
          const ks = byName[c.name];
          if (!ks) missing.add(c.name); else if (ks.length > 1) dup.add(c.name); else cells.push({ key: ks[0], date: c.date, qty: c.qty });
        });
        plans.push({ name, cells, keys, missing: [...missing], dup: [...dup], bad: res.bad, exists: data.partners.some(p => p.name === name) });
      });
      const html = '<b>取り込む内容</b><pre>' + esc(plans.map(p => p.skip ? `■${p.name}：${p.skip}` :
        `■${p.name}${p.exists ? '（既存。同じ日の数量を上書き）' : '（新規）'}\n  商品：${p.keys.length}件／数量セル：${p.cells.length}件` +
        (p.missing.length ? `\n  在庫管理に無い商品（読み飛ばし）：${p.missing.join('、')}` : '') +
        (p.dup.length ? `\n  複数カテゴリにある商品（読み飛ばし）：${p.dup.join('、')}` : '') +
        (p.bad.length ? `\n  不正な値（読み飛ばし）：${p.bad.length}件\n    ` + p.bad.slice(0, 5).map(b => b.line + '行目 ' + b.reason).join('\n    ') : '')).join('\n')) + '</pre>';
      ask(html, () => {
        let n = 0;
        plans.filter(p => !p.skip).forEach(p => {
          let pt = data.partners.find(x => x.name === p.name);
          if (!pt) { pt = { name: p.name, items: [], qty: {} }; data.partners.push(pt); }
          p.keys.forEach(k => { if (!pt.items.includes(k)) { pt.items.push(k); pt.qty[k] = pt.qty[k] || {}; } });
          p.cells.forEach(c => {
            if (!pt.items.includes(c.key)) pt.items.push(c.key);
            (pt.qty[c.key] = pt.qty[c.key] || {})[c.date] = c.qty; n++;
          });
        });
        save(); render(); say(`${n}件の数量を取り込みました`);
      });
    }).catch(err => say('読み込めませんでした：' + err.message, true));
  };

  // ---------- 自動バックアップ（毎日最初に開いたとき／更新したとき） ----------
  // B＝選んだフォルダに「在庫_日付.xlsx」「取引先_日付.xlsx」／C＝ブラウザ内に30日分の履歴
  const B = window.Backup;
  const hasData = () => data.categories.some(c => c.items.length) || data.partners.length;
  function bkBanner(msg, btnText, onBtn) {
    const el = $('#bk'); el.hidden = !msg; if (!msg) return;
    $('#bkMsg').textContent = msg; const b = $('#bkBtn'); b.hidden = !btnText; b.textContent = btnText || ''; b.onclick = onBtn || null;
  }
  async function backupNow(gesture) {
    if (!hasData()) return;   // 空のデータでは取らない（取り込み前の空バックアップを防ぐ）
    const day = L.fmt(today());
    let r;
    try { r = await B.run(day, () => JSON.stringify(data), () => ({ '在庫': toBytes(stockBook()), '取引先': toBytes(partnerBook()) }), gesture); }
    catch (e) { return bkBanner('バックアップに失敗しました：' + e.message); }
    if (r.need === 'error') bkBanner(r.msg);
    else if (r.need === 'folder') bkBanner('バックアップ先のフォルダが未設定です。', 'フォルダを選ぶ', chooseFolder);
    else if (r.need === 'permission') bkBanner('バックアップ先フォルダへの保存に、許可が必要です。', '許可して保存', () => backupNow(true));
    else if (r.need === 'unsupported') bkBanner('このブラウザはフォルダへの保存に対応していません（Chrome か Edge を使ってください）。ブラウザ内の履歴だけ保存しました。');
    else bkBanner('');
    if (r.file || r.snap) say(r.file ? '今日のバックアップを保存しました' : '今日のバックアップ（ブラウザ内）を保存しました');
  }
  async function chooseFolder() {
    if (!B.supported()) return say('このブラウザはフォルダ保存に対応していません（Chrome か Edge を使ってください）', true);
    try { await B.pickDir(); } catch (e) { if (e.name !== 'AbortError') say('フォルダを選べませんでした：' + e.message, true); return; }
    if (hasData()) await backupNow(true); else say('バックアップ先を設定しました');
  }
  $('#btnFolder').onclick = chooseFolder;
  $('#btnRestore').onclick = () => B.listSnaps().then(days => {
    if (!days.length) return say('ブラウザ内の履歴はまだありません', true);
    ask('<label>戻す日付（その日の最初に開いたときの状態）<select id="rd">' + days.map(d => `<option>${d}</option>`).join('') + '</select></label>' +
      '<p>今のデータは、選んだ日のデータに置き換わります。</p>', () => {
      const day = $('#rd').value;
      B.getSnap(day).then(j => {
        data = JSON.parse(j); save(); render(); say(`${day} の状態に戻しました（次回起動時に引き落とし確認が出ることがあります）`);
      }).catch(err => say('戻せませんでした：' + err.message, true));
    });
  }).catch(err => say('履歴を読めませんでした：' + err.message, true));
  $('#btnUndo').onclick = undoDeduction;
  // データ操作メニュー：項目を押したら閉じる／外をクリックしても閉じる
  document.querySelectorAll('#dataMenu .pop button').forEach(b => b.addEventListener('click', () => { $('#dataMenu').open = false; }));
  document.addEventListener('click', e => { const m = $('#dataMenu'); if (m.open && !m.contains(e.target)) m.open = false; });
  // 更新：保存済みのデータを読み直して、表示中のタブを描き直す（日付が変わっていれば引き落としの確認も出す）
  $('#btnRefresh').onclick = () => {
    const act = document.activeElement; if (act && act.blur) act.blur();   // 入力中の値を先に保存する
    data = load(); render(); backupNow(false).then(() => { runDeduction(); say('更新しました'); });
  };

  // ---------- 全体 ----------
  document.querySelectorAll('#parentTabs button').forEach(b => b.onclick = () => {
    ui.tab = b.dataset.tab;
    document.querySelectorAll('#parentTabs button').forEach(x => x.classList.toggle('active', x === b));
    render();
  });
  function render() { ui.tab === 'inventory' ? renderInventory() : renderPartner(); }
  render();
  backupNow(false).then(runDeduction);
})();
