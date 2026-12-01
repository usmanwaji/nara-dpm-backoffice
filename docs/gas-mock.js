/* โหมดทดลอง (demo) สำหรับ GitHub Pages
   จำลองบริการของ Google Apps Script ในเบราว์เซอร์ แล้วรัน Code.gs ตัวจริงบนข้อมูลตัวอย่าง
   ข้อมูลอยู่แค่ในหน้าเว็บนี้ รีเฟรชแล้วรีเซ็ต ไม่มีการส่งข้อมูลไปที่ใด */
(function () {
  function sha256(ascii) { // คืนค่าเป็น byte array
    const bytes = new TextEncoder().encode(ascii);
    const K = [], H = [], isP = n => { for (let f = 2; f * f <= n; f++) if (n % f === 0) return false; return true; };
    for (let c = 2, i = 0; i < 64; c++) if (isP(c)) { if (i < 8) H[i] = (Math.pow(c, 1 / 2) * 4294967296) | 0; K[i++] = (Math.pow(c, 1 / 3) * 4294967296) | 0; }
    const l = bytes.length, words = [];
    for (let i = 0; i < l; i++) words[i >> 2] |= bytes[i] << (24 - (i % 4) * 8);
    words[l >> 2] |= 0x80 << (24 - (l % 4) * 8);
    words[(((l + 8) >> 6) << 4) + 15] = l * 8;
    const r = (v, n) => (v >>> n) | (v << (32 - n));
    for (let j = 0; j < words.length; j += 16) {
      const w = words.slice(j, j + 16); for (let i = 0; i < 16; i++) w[i] = w[i] | 0;
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        if (i >= 16) { const w15 = w[i - 15], w2 = w[i - 2]; w[i] = (w[i - 16] + (r(w15, 7) ^ r(w15, 18) ^ (w15 >>> 3)) + w[i - 7] + (r(w2, 17) ^ r(w2, 19) ^ (w2 >>> 10))) | 0; }
        const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0; H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    const out = []; H.forEach(v => { for (let s = 24; s >= 0; s -= 8) { const b = (v >>> s) & 255; out.push(b > 127 ? b - 256 : b); } });
    return out;
  }
  function makeSheet(name) {
    let data = [];
    const sh = {
      getName: () => name,
      getLastRow: () => { for (let r = data.length; r > 0; r--) if ((data[r - 1] || []).some(v => v !== '' && v !== undefined)) return r; return 0; },
      getLastColumn: () => Math.max(0, ...data.map(r => { let c = r.length; while (c > 0 && (r[c - 1] === '' || r[c - 1] === undefined)) c--; return c; })),
      getRange: (r, c, nr = 1, nc = 1) => {
        const rg = {
          getValues: () => { const o = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) { const v = (data[r - 1 + i] || [])[c - 1 + j]; row.push(v === undefined ? '' : v); } o.push(row); } return o; },
          setValues: v => { v.forEach((row, i) => { data[r - 1 + i] = data[r - 1 + i] || []; row.forEach((x, j) => { data[r - 1 + i][c - 1 + j] = x; }); }); return rg; },
          setNumberFormats: () => rg, setBackground: () => rg, setFontColor: () => rg, setFontWeight: () => rg, setHorizontalAlignment: () => rg
        };
        return rg;
      },
      clear: () => { data = []; }, setFrozenRows: () => {}, autoResizeColumns: () => {}, deleteRow: r => { data.splice(r - 1, 1); }
    };
    return sh;
  }
  const sheets = [makeSheet('Sheet1')];
  const SS = { getId: () => 'demo', getUrl: () => '#', getName: () => 'ฐานข้อมูลตัวอย่าง (โหมดทดลอง)', getSheets: () => sheets.slice(),
    getSheetByName: n => sheets.find(s => s.getName() === n) || null, insertSheet: n => { const s = makeSheet(n); sheets.push(s); return s; }, deleteSheet: s => sheets.splice(sheets.indexOf(s), 1) };
  const cache = new Map(), props = new Map(), triggers = [];
  const pad = n => String(n).padStart(2, '0');
  const G = {
    Logger: { log: () => {} },
    SpreadsheetApp: { openById: () => SS, getActiveSpreadsheet: () => null, create: () => SS, getUi: () => { throw new Error('demo'); } },
    Utilities: {
      formatDate: (d, tz, p) => { const t = new Date(d.getTime() + 7 * 3600000); const m = { yyyy: t.getUTCFullYear(), yy: String(t.getUTCFullYear()).slice(2), MM: pad(t.getUTCMonth() + 1), dd: pad(t.getUTCDate()), HH: pad(t.getUTCHours()), mm: pad(t.getUTCMinutes()), ss: pad(t.getUTCSeconds()) }; return p.replace(/yyyy|yy|MM|dd|HH|mm|ss/g, k => m[k]); },
      computeDigest: (a, s) => sha256(s), getUuid: () => crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now(),
      DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 }
    },
    CacheService: { getScriptCache: () => ({ get: k => cache.has(k) ? cache.get(k) : null, put: (k, v) => cache.set(k, v), remove: k => cache.delete(k) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props.has(k) ? props.get(k) : null, setProperty: (k, v) => props.set(k, v) }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    Session: { getActiveUser: () => ({ getEmail: () => 'demo' }), getEffectiveUser: () => ({ getEmail: () => 'demo' }) },
    UrlFetchApp: { fetch: () => { throw new Error('โหมดทดลองไม่ส่ง LINE จริง'); } },
    ScriptApp: { getProjectTriggers: () => triggers, deleteTrigger: () => {}, newTrigger: fn => { const ch = { timeBased: () => ch, everyDays: () => ch, atHour: () => ch, inTimezone: () => ch, create: () => triggers.push({ getHandlerFunction: () => fn }) }; return ch; } },
    HtmlService: {}
  };
  window.__demoBoot = async function () {
    const code = await fetch('Code.gs').then(r => r.text());
    const names = Object.keys(G);
    const fn = new Function(...names, code + '\n;return { api, login, setupSystem, writeRow_, rows_, makePassword_ };');
    const exp = fn(...names.map(n => G[n]));
    exp.setupSystem();
    // ตั้งรหัสผ่านทดลองที่รู้กันทั่วไป (เฉพาะโหมดทดลอง)
    exp.rows_('users').forEach(u => { u['รหัสผ่าน'] = exp.makePassword_('demo1234'); exp.writeRow_('users', u._row, u); });
    exp.rows_('settings').forEach(s => { if (s.Key === 'LINE_NOTIFY_ON') { s.Value = 'false'; exp.writeRow_('settings', s._row, s); } });
    const mk = () => { const o = {}; const p = new Proxy({}, { get(_, k) {
      if (k === 'withSuccessHandler') return h => { o.s = h; return p; };
      if (k === 'withFailureHandler') return h => { o.f = h; return p; };
      return (...a) => setTimeout(() => { try { const r = JSON.parse(JSON.stringify(exp[k](...a))); o.s && o.s(r); } catch (e) { o.f && o.f(e); } }, 120);
    } }); return p; };
    window.google = { script: { get run() { return mk(); } } };
  };
})();
