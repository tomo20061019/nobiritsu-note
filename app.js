/* 端末内の保存（IndexedDB）・バックアップ・インストール。
   ページ本体は window.claude.use("db") の形で保存先を呼ぶので、同じ形をここで用意する。 */
(() => {
  const mem = new Map(), subs = new Set();
  const bus = 'BroadcastChannel' in window ? new BroadcastChannel('nobiritsu-note') : null;
  const copy = o => JSON.parse(JSON.stringify(o));
  const freeze = o => { if (o && typeof o === 'object') { Object.values(o).forEach(freeze); Object.freeze(o); } return o; };
  const colOf = p => p.slice(0, p.lastIndexOf('/'));

  const open = () => new Promise((ok, ng) => {
    const q = indexedDB.open('nobiritsu-note', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('docs');
    q.onsuccess = () => ok(q.result);
    q.onerror = q.onblocked = () => ng(q.error);
  });
  const run = (idb, mode, f) => new Promise((ok, ng) => {
    const t = idb.transaction('docs', mode); f(t.objectStore('docs'));
    t.oncomplete = () => ok();
    t.onerror = t.onabort = () => ng({ code: t.error?.name === 'QuotaExceededError' ? 'quota_exceeded' : 'unavailable', message: String(t.error) });
  });
  const load = idb => new Promise((ok, ng) => {
    const m = new Map(), c = idb.transaction('docs').objectStore('docs').openCursor();
    c.onsuccess = () => { const r = c.result; if (r) { m.set(r.key, r.value); r.continue(); } else ok(m); };
    c.onerror = () => ng(c.error);
  });
  const doc1 = (p, v) => ({ id: p.slice(p.lastIndexOf('/') + 1), exists: v !== undefined, data: () => v === undefined ? undefined : freeze(copy(v)), metadata: { fromCache: false, hasPendingWrites: false } });
  const snap = c => { const docs = [...mem].filter(([p]) => colOf(p) === c).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([p, v]) => doc1(p, v)); return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false, hasPendingWrites: false } }; };
  const fire = c => { for (const s of subs) if (s.c === c) queueMicrotask(() => subs.has(s) && s.f(snap(c))); };

  const ready = open().then(async idb => {
    for (const [k, v] of await load(idb)) mem.set(k, v);
    navigator.storage?.persist?.().catch(() => {});
    if (bus) bus.onmessage = async () => { const m = await load(idb); mem.clear(); for (const [k, v] of m) mem.set(k, v); for (const c of new Set([...subs].map(s => s.c))) fire(c); };
    return idb;
  });
  const put = async (p, v) => {
    const idb = await ready;
    await run(idb, 'readwrite', s => v === undefined ? s.delete(p) : s.put(v, p));
    if (v === undefined) mem.delete(p); else mem.set(p, v);
    fire(colOf(p)); bus?.postMessage(1);
  };
  const db = {
    doc: p => ({ get: async () => doc1(p, mem.get(p)), set: v => put(p, copy(v)), delete: () => put(p) }),
    collection: c => ({ onSnapshot: f => { const s = { c, f }; subs.add(s); fire(c); return () => subs.delete(s); } })
  };
  const save = ({ filename, data }) => {
    const u = URL.createObjectURL(new Blob([data], { type: filename.endsWith('.json') ? 'application/json' : 'text/csv' }));
    const a = Object.assign(document.createElement('a'), { href: u, download: filename });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000);
  };
  window.claude = { use: async n => n === 'db' ? ready.then(() => db, () => null) : n === 'downloads' ? { save: async o => save(o) } : null };

  /* 画面に足す部品 */
  const $ = i => document.getElementById(i), P = /^(videos|settings|clients)\/[\w\-.~:@+]{1,200}$/;
  let ask = null, pending = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; const b = $('bInst'); if (b) b.hidden = false; });
  addEventListener('appinstalled', () => { ask = null; $('bInst').hidden = true; });
  document.addEventListener('DOMContentLoaded', () => {
    $('bInst').hidden = !ask;
    $('bInst').onclick = async () => { if (!ask) return; const e = ask; ask = null; $('bInst').hidden = true; await e.prompt(); };
    const say = t => { $('bkMsg').textContent = t; };
    $('bkOut').onclick = async () => {
      try { await ready; const d = new Date(), z = n => String(n).padStart(2, '0');
        save({ filename: `nobiritsu-note-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}.json`, data: JSON.stringify({ app: 'nobiritsu-note', version: 1, saved: d.toISOString(), docs: Object.fromEntries(mem) }) });
        say(`${[...mem.keys()].filter(k => k.startsWith('videos/')).length}本の動画を書き出しました。`);
      } catch { say('書き出せませんでした。ブラウザの保存領域を使えない可能性があります。'); }
    };
    $('bkIn').onchange = async e => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try { const j = JSON.parse(await f.text()); if (j.app !== 'nobiritsu-note' || !j.docs || typeof j.docs !== 'object') throw 0;
        const L = Object.entries(j.docs); if (L.some(([k, v]) => !P.test(k) || !v || typeof v !== 'object' || Array.isArray(v))) throw 0;
        pending = L; const n = L.filter(([k]) => k.startsWith('videos/')).length, now = [...mem.keys()].filter(k => k.startsWith('videos/')).length;
        $('rsP').textContent = `バックアップの動画${n}本に入れ替えます。いま入っている動画${now}本と設定は消えます。`; $('dRs').showModal();
      } catch { say('このファイルは読み込めません。このアプリで書き出したバックアップを選んでください。'); }
    };
    $('rsNo').onclick = () => $('dRs').close();
    $('rsGo').onclick = async () => {
      try { const idb = await ready; await run(idb, 'readwrite', s => { s.clear(); for (const [k, v] of pending) s.put(v, k); });
        try { localStorage.removeItem('yt-last'); } catch {} bus?.postMessage(1); location.reload();
      } catch { $('dRs').close(); say('復元できませんでした。いまのデータはそのまま残っています。'); }
    };
  });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
})();
