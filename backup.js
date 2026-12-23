// 自動バックアップ：B＝指定フォルダにExcel保存（File System Access API）／C＝ブラウザ内（IndexedDB）に履歴
(function () {
  const KEEP_DAYS = 30;
  const DB = 'yamaki-stock-backup', SNAPS = 'snaps', META = 'meta';
  const STATE_KEY = 'yamaki-stock-backup-state';   // {snap:'YYYY-MM-DD', file:'YYYY-MM-DD'}
  const DIR_RE = /^\d{4}-\d{2}-\d{2}$/, FILE_RE = /^(在庫|取引先)_\d{4}-\d{2}-\d{2}\.xlsx$/;

  function openDb() {
    return new Promise((ok, ng) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(SNAPS); r.result.createObjectStore(META); };
      r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error);
    });
  }
  function tx(store, mode, fn) {
    return openDb().then(db => new Promise((ok, ng) => {
      const t = db.transaction(store, mode), s = t.objectStore(store); let out;
      Promise.resolve(fn(s)).then(v => { out = v; }, ng);
      t.oncomplete = () => { db.close(); ok(out); }; t.onerror = t.onabort = () => { db.close(); ng(t.error); };
    }));
  }
  const rq = r => new Promise((ok, ng) => { r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); });
  const state = () => { try { return JSON.parse(localStorage.getItem(STATE_KEY)) || {}; } catch (e) { return {}; } };
  const setState = o => localStorage.setItem(STATE_KEY, JSON.stringify(Object.assign(state(), o)));
  const daysAgo = (day, n) => { const [y, m, d] = day.split('-').map(Number); const t = new Date(y, m - 1, d - n); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };

  // ---- C：ブラウザ内の履歴 ----
  function saveSnap(day, json) {
    const limit = daysAgo(day, KEEP_DAYS);
    return tx(SNAPS, 'readwrite', s => {
      s.put(json, day);
      return rq(s.getAllKeys()).then(keys => keys.filter(k => k < limit).forEach(k => s.delete(k)));
    });
  }
  const listSnaps = () => tx(SNAPS, 'readonly', s => rq(s.getAllKeys())).then(k => k.sort().reverse());
  const getSnap = day => tx(SNAPS, 'readonly', s => rq(s.get(day)));

  // ---- B：フォルダ ----
  const supported = () => typeof window.showDirectoryPicker === 'function';
  const getDir = () => tx(META, 'readonly', s => rq(s.get('dir'))).catch(() => null);
  const setDir = h => tx(META, 'readwrite', s => { s.put(h, 'dir'); });
  async function pickDir() { const h = await window.showDirectoryPicker({ mode: 'readwrite' }); await setDir(h); setState({ file: null }); return h; }
  async function permission(h, ask) {
    const o = { mode: 'readwrite' };
    if (await h.queryPermission(o) === 'granted') return true;
    return ask && (await h.requestPermission(o)) === 'granted';
  }
  async function writeFile(dir, name, bytes) {
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable(); await w.write(bytes); await w.close();
  }
  // 30日より古い「YYYY-MM-DD」フォルダを消す。中身は、アプリが作った名前のxlsxだけを消し、他のファイルが残るフォルダは消さない
  async function prune(dir, day) {
    const limit = daysAgo(day, KEEP_DAYS), old = [];
    for await (const [name, h] of dir.entries()) if (h.kind === 'directory' && DIR_RE.test(name) && name < limit) old.push([name, h]);
    for (const [name, h] of old) {
      for await (const [fn, fh] of h.entries()) if (fh.kind === 'file' && FILE_RE.test(fn)) await h.removeEntry(fn);
      try { await dir.removeEntry(name); } catch (e) { /* 他のファイルが残っているので消さない */ }
    }
    return old.length;
  }

  // 今日のバックアップが未取得なら取る。戻り値：{snap, file, note, need}
  //   need: 'folder'（フォルダ未設定）／'permission'（許可待ち）／'error'
  // files＝{ '在庫': Uint8Array, '取引先': Uint8Array }（作る側から受け取る）
  async function run(day, makeJson, makeFiles, userGesture) {
    const st = state(), res = { snap: false, file: false, need: null, msg: '' };
    if (st.snap !== day) {
      try { await saveSnap(day, makeJson()); setState({ snap: day }); res.snap = true; }
      catch (e) { res.need = 'error'; res.msg = 'ブラウザ内の履歴を保存できませんでした：' + e.message; }
    }
    if (st.file !== day) {
      if (!supported()) { res.need = res.need || 'unsupported'; return res; }
      const dir = await getDir();
      if (!dir) { res.need = res.need || 'folder'; return res; }
      try {
        if (!(await permission(dir, userGesture))) { res.need = res.need || 'permission'; return res; }
        const f = makeFiles();
        const sub = await dir.getDirectoryHandle(day, { create: true });   // 今日のフォルダ「YYYY-MM-DD」
        for (const [k, bytes] of Object.entries(f)) await writeFile(sub, k + '_' + day + '.xlsx', bytes);
        await prune(dir, day); setState({ file: day }); res.file = true;
      } catch (e) { res.need = 'error'; res.msg = 'フォルダに保存できませんでした：' + e.message; }
    }
    return res;
  }

  window.Backup = { KEEP_DAYS, supported, pickDir, getDir, run, listSnaps, getSnap, daysAgo, state, FILE_RE };
})();
