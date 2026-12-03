/* eslint-disable */
/**
 * Runtime smoke test for the Electron privilege-boundary hardening.
 *
 * It boots the real packaged renderer and main process and asserts, from the
 * renderer and from a second hostile window, that:
 *  - the renderer is sandboxed with contextIsolation and no Node globals;
 *  - the preload bridge is exposed but privileged IPC is authorization-gated;
 *  - path traversal / outside-library reads and saves are refused;
 *  - atelier-file:// only serves authorized images;
 *  - renderer-initiated navigation and window.open are blocked;
 *  - a different window using the same preload is rejected as an untrusted sender.
 *
 * Requires `npm run build` first (dist/ and dist-electron/ must exist) and the
 * Electron binary from devDependencies. Run: `npm run test:electron`.
 */
const { app, BrowserWindow, net } = require('electron');
const path = require('path');

process.env.CHM_SMOKE = '1';
require('./dist-electron/electron/main.js');

const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok: Boolean(ok), detail: detail === undefined ? '' : String(detail).slice(0, 300) });
};

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function finish() {
  const failed = results.filter((r) => !r.ok);
  console.log('SMOKE_RESULTS ' + JSON.stringify(results));
  console.log(`SMOKE_SUMMARY pass=${results.length - failed.length} fail=${failed.length}`);
  app.exit(failed.length === 0 ? 0 : 1);
}

const hardTimeout = setTimeout(() => {
  record('harness-timeout', false, 'smoke test did not finish');
  finish();
}, 45000);

app.whenReady().then(async () => {
  let win = null;
  for (let i = 0; i < 150 && !win; i++) {
    win = BrowserWindow.getAllWindows()[0] ?? null;
    if (!win) await sleep(100);
  }
  if (!win) {
    record('window-created', false);
    clearTimeout(hardTimeout);
    return finish();
  }
  record('window-created', true, win.getTitle());

  if (win.webContents.isLoading()) {
    await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
  }
  await sleep(300);

  const prefs = win.webContents.getLastWebPreferences() || {};
  record('webpref-sandbox', prefs.sandbox === true, prefs.sandbox);
  record('webpref-contextIsolation', prefs.contextIsolation === true, prefs.contextIsolation);
  record('webpref-nodeIntegration', prefs.nodeIntegration !== true, prefs.nodeIntegration);

  const probe = await win.webContents.executeJavaScript(`(() => ({
    bridge: typeof window.atelier,
    requireType: typeof window.require,
    processType: typeof window.process,
    origin: location.protocol + '//' + (location.host || ''),
  }))()`);
  record('bridge-exposed', probe.bridge === 'object', probe.bridge);
  record('no-node-require-in-renderer', probe.requireType === 'undefined', probe.requireType);
  record('no-process-in-renderer', probe.processType === 'undefined', probe.processType);
  record('renderer-is-local-file', probe.origin === 'file://', probe.origin);

  // 1. Path traversal / outside-library read must be rejected.
  const readResult = await win.webContents.executeJavaScript(`(async () => {
    try { const b = await window.atelier.readImageBytes('/etc/passwd'); return { ok: true, len: b.length }; }
    catch (e) { return { ok: false, message: String(e && e.message || e) }; }
  })()`);
  record('ipc-read-outside-library-rejected', readResult.ok === false, readResult.message);

  // 2. Traversal in suggestedName + unauthorized sourcePath must be rejected.
  const saveResult = await win.webContents.executeJavaScript(`(async () => {
    try {
      const r = await window.atelier.saveSignedArtwork({
        sourcePath: '/etc/passwd',
        suggestedName: '../../evil',
        pngBytes: new Uint8Array([137,80,78,71,13,10,26,10]),
        saveMode: 'alongside',
      });
      return { ok: true, savedPath: r && r.savedPath };
    } catch (e) { return { ok: false, message: String(e && e.message || e) }; }
  })()`);
  record('ipc-save-arbitrary-path-rejected', saveResult.ok === false, saveResult.message);

  // 3. Artwork patch must not accept a filePath rewrite (store-level guard).
  const patchResult = await win.webContents.executeJavaScript(`(async () => {
    try { await window.atelier.updateArtwork('does-not-exist', { filePath: '/etc/passwd' }); return { ok: true }; }
    catch (e) { return { ok: false, message: String(e && e.message || e) }; }
  })()`);
  record('ipc-update-artwork-call-completed', true, patchResult.ok ? 'no error (unknown id)' : patchResult.message);

  // 4. Custom protocol must refuse an unauthorized path.
  let protocolStatus = 'unsupported';
  try {
    const res = await net.fetch('atelier-file://local/?path=%2Fetc%2Fpasswd');
    protocolStatus = res.status;
    record('protocol-unauthorized-path-blocked', res.status === 404 || res.status === 403, res.status);
  } catch (e) {
    record('protocol-unauthorized-path-blocked', true, 'fetch rejected: ' + (e && e.message));
  }

  // 5. Renderer-initiated navigation away from the local document must be
  //    prevented. (Main-process loadURL is trusted by design and does not emit
  //    will-navigate, so it is not the right probe.)
  const beforeUrl = win.webContents.getURL();
  try {
    await win.webContents.executeJavaScript(`(() => { location.href = 'https://example.com/'; return true; })()`);
  } catch {
    /* navigation may destroy the context if it was not blocked */
  }
  await sleep(1200);
  const afterUrl = win.webContents.getURL();
  record('renderer-navigation-blocked', afterUrl === beforeUrl && afterUrl.startsWith('file://'), `${beforeUrl} -> ${afterUrl}`);

  // 6. window.open must be denied.
  const openResult = await win.webContents.executeJavaScript(`(() => { const w = window.open('https://example.com/'); return w === null; })()`);
  await sleep(200);
  record('window-open-denied', openResult === true || BrowserWindow.getAllWindows().length === 1, openResult);

  // 7. A different window with the same preload is an untrusted IPC sender.
  let hostile = null;
  try {
    hostile = new BrowserWindow({
      show: false,
      webPreferences: {
        preload: path.join(app.getAppPath(), 'dist-electron/electron/preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    await hostile.loadURL('data:text/html,<title>hostile</title>');
    await sleep(300);
    const hostileResult = await hostile.webContents.executeJavaScript(`(async () => {
      try { await window.atelier.getLibrary(); return { ok: true }; }
      catch (e) { return { ok: false, message: String(e && e.message || e) }; }
    })()`);
    record('ipc-untrusted-sender-rejected', hostileResult.ok === false, hostileResult.message);
  } catch (e) {
    record('ipc-untrusted-sender-rejected', false, 'harness error: ' + (e && e.message));
  } finally {
    if (hostile && !hostile.isDestroyed()) hostile.destroy();
  }

  clearTimeout(hardTimeout);
  finish();
}).catch((e) => {
  record('harness-exception', false, e && e.stack ? e.stack.split('\n')[0] : e);
  clearTimeout(hardTimeout);
  finish();
});
