// 計算ロジック（画面に依存しない）。ブラウザでは window.Logic、Node では module.exports
(function (root) {
  const pad = n => String(n).padStart(2, '0');
  const fmt = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const r = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return r; };

  // ---- 祝日（外部通信なし。春分・秋分は1980〜2099年の近似式）----
  function nthMonday(y, m, n) {
    const first = new Date(y, m - 1, 1);
    const off = (8 - first.getDay()) % 7;      // 最初の月曜までの日数
    return new Date(y, m - 1, 1 + off + (n - 1) * 7);
  }
  const equinox = (y, base) => Math.floor(base + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));
  const holidayCache = {};
  function holidaysOfYear(y) {
    if (holidayCache[y]) return holidayCache[y];
    const map = {};
    const add = (m, d, name) => { map[fmt(new Date(y, m - 1, d))] = name; };
    add(1, 1, '元日');
    map[fmt(nthMonday(y, 1, 2))] = '成人の日';
    add(2, 11, '建国記念の日');
    if (y >= 2020) add(2, 23, '天皇誕生日');
    add(3, equinox(y, 20.8431), '春分の日');
    add(4, 29, '昭和の日');
    add(5, 3, '憲法記念日'); add(5, 4, 'みどりの日'); add(5, 5, 'こどもの日');
    map[fmt(nthMonday(y, 7, 3))] = '海の日';
    add(8, 11, '山の日');
    map[fmt(nthMonday(y, 9, 3))] = '敬老の日';
    add(9, equinox(y, 23.2488), '秋分の日');
    map[fmt(nthMonday(y, 10, 2))] = 'スポーツの日';
    add(11, 3, '文化の日'); add(11, 23, '勤労感謝の日');
    // 振替休日：日曜が祝日なら、次の「祝日でない日」
    Object.keys(map).slice().forEach(k => {
      const d = parse(k);
      if (d.getDay() === 0) {
        let n = addDays(d, 1);
        while (map[fmt(n)]) n = addDays(n, 1);
        map[fmt(n)] = '振替休日';
      }
    });
    // 国民の休日：祝日に挟まれた平日（日曜でない）
    for (let m = 1; m <= 12; m++) for (let d = 1; d <= 31; d++) {
      const dt = new Date(y, m - 1, d);
      if (dt.getMonth() !== m - 1) continue;
      const k = fmt(dt);
      if (map[k] || dt.getDay() === 0) continue;
      if (map[fmt(addDays(dt, -1))] && map[fmt(addDays(dt, 1))]) map[k] = '国民の休日';
    }
    return (holidayCache[y] = map);
  }
  const holidayName = s => holidaysOfYear(Number(s.slice(0, 4)))[s] || null;

  // ---- 表示期間：今日〜当月を含め3か月分の月末 ----
  function period(today) {
    const end = new Date(today.getFullYear(), today.getMonth() + 3, 0);
    return { start: fmt(today), end: fmt(end) };
  }
  function datesBetween(a, b) {
    const out = []; for (let d = parse(a); fmt(d) <= b; d = addDays(d, 1)) out.push(fmt(d)); return out;
  }
  function monthsOf(p) {      // ['2026-11','2026-12','2027-01']
    return [...new Set(datesBetween(p.start, p.end).map(s => s.slice(0, 7)))];
  }

  // ---- 集計 ----
  function totalFor(partners, key, start, end) {
    let sum = 0;
    partners.forEach(p => {
      const q = (p.qty && p.qty[key]) || {};
      for (const d in q) if (d >= start && d <= end) sum += q[d];
    });
    return sum;
  }
  function dayTotal(partners, key, date) {
    return partners.reduce((s, p) => s + (((p.qty || {})[key] || {})[date] || 0), 0);
  }

  // ---- 引き落とし：deductedUntil の翌日〜昨日を順に、商品ごとに合計 ----
  function pendingDeduction(data, today) {
    const yesterday = fmt(addDays(today, -1));
    if (!data.deductedUntil) return { init: true, yesterday, days: [], byItem: {} };
    const days = datesBetween(fmt(addDays(parse(data.deductedUntil), 1)), yesterday);
    const byItem = {};
    days.forEach(d => {
      data.categories.forEach(c => c.items.forEach(it => {
        const key = c.name + '/' + it.name;
        const n = dayTotal(data.partners, key, d);
        if (n) byItem[key] = (byItem[key] || 0) + n;
      }));
    });
    return { init: false, yesterday, days, byItem };
  }


  // ---- 取引先シートCSV：月ブロック（見出し行：B列以降が日付／データ行：商品名＋日別数量／空行で区切り）----
  function parseCsv(text) {
    const rows = []; let row = [], cell = '', q = false;
    text = text.replace(/^﻿/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  function normDate(s) {
    const m = /^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})$/.exec(String(s).trim());
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3]);
    return d.getMonth() === +m[2] - 1 ? fmt(d) : null;
  }
  // 戻り値：cells=[{name,date,qty}]、bad=[{line,reason}]
  function parsePartnerCsv(text) {
    const rows = parseCsv(text), cells = [], bad = [], items = [];
    let dates = null;
    rows.forEach((r, i) => {
      const line = i + 1, a = (r[0] || '').trim();
      if (r.every(x => !String(x).trim())) { dates = null; return; }
      const ds = r.slice(1).map(normDate);
      if (ds.some(Boolean)) { dates = ds; return; }          // 見出し行
      if (!dates || !a) return;                                // 基準日の行など
      if (!items.includes(a)) items.push(a);                   // 数量が空の商品も、取引先の商品として残す
      r.slice(1).forEach((v, j) => {
        const t = String(v).trim();
        if (!dates[j] || t === '') return;
        if (!/^\d+$/.test(t)) { bad.push({ line, reason: `「${a}」${dates[j]}の数量「${t}」が整数ではありません` }); return; }
        if (Number(t) > 0) cells.push({ name: a, date: dates[j], qty: Number(t) });
      });
    });
    return { cells, bad, items };
  }

  const api = { parseCsv, normDate, parsePartnerCsv, fmt, parse, addDays, holidaysOfYear, holidayName, period, datesBetween, monthsOf, totalFor, dayTotal, pendingDeduction };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Logic = api;
})(typeof window !== 'undefined' ? window : globalThis);
