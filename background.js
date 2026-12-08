// Nerdy Prince 2FA — background service worker (MV3, ES module).
//
// Security model
//  * The decrypted vault + derived key live ONLY in this worker's memory.
//  * When the worker is torn down (or the user locks / auto-lock fires) the key
//    is gone and every secret with it. Nothing sensitive is ever written to
//    chrome.storage in the clear.
//  * All privileged operations (code generation, export) go through here so the
//    pages never touch raw secrets directly except via an explicit reveal.
//
// The worker is kept warm while any UI port is connected (popup / side panel),
// and re-locks itself on idle via chrome.alarms.

import { Vault } from './lib/vault.js';

const vault = new Vault();
const ports = new Set();
const AUTO_LOCK_ALARM = 'np2fa.autolock';

/* ------------------------------ port plumbing ------------------------------ */

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'np2fa') return;
  ports.add(port);
  port.onDisconnect.addListener(() => ports.delete(port));
  port.onMessage.addListener((msg) => {
    handle(msg)
      .then((result) => safePost(port, { rid: msg.rid, ok: true, result }))
      .catch((err) => safePost(port, { rid: msg.rid, ok: false, error: String(err && err.message ? err.message : err) }));
  });
  // Tell the UI the current status as soon as it connects.
  safePost(port, { event: 'status', payload: status() });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // One-shot messaging (content script, context menu helpers).
  handle(msg, sender)
    .then((result) => sendResponse({ ok: true, result }))
    .catch((err) => sendResponse({ ok: false, error: String(err && err.message ? err.message : err) }));
  return true; // async
});

function safePost(port, data) {
  try {
    port.postMessage(data);
  } catch {
    ports.delete(port);
  }
}

function broadcast(event, payload) {
  for (const p of ports) safePost(p, { event, payload });
}

function status() {
  return {
    exists: vault.hasVaultFlag === true,
    unlocked: vault.isUnlocked,
    count: vault.accounts.length,
    settings: vault.settings,
  };
}

/* ------------------------------ router ------------------------------ */

async function handle(msg, sender = {}) {
  const type = msg && msg.type;
  if (!type) throw new Error('missing message type');
  if (vault.isUnlocked) vault.touch();

  switch (type) {
    /* ---- lifecycle ---- */
    case 'status': {
      // Ensure we know whether a vault file exists (cheap read once).
      vault.hasVaultFlag = await vault.exists();
      if (vault.isUnlocked) {
        vault.hasVaultFlag = true;
        return status();
      }
      await vault.loadSettings();
      return status();
    }
    case 'vault.create': {
      await vault.loadSettings();
      await vault.create(msg.password);
      vault.hasVaultFlag = true;
      await scheduleAutoLock();
      broadcast('status', status());
      return { ok: true };
    }
    case 'vault.unlock': {
      await vault.loadSettings();
      await vault.unlock(msg.password);
      vault.hasVaultFlag = true;
      await scheduleAutoLock();
      broadcast('status', status());
      return { ok: true, count: vault.accounts.length };
    }
    case 'vault.lock': {
      vault.lock();
      broadcast('status', status());
      return { ok: true };
    }
    case 'vault.checkPassword':
      return { ok: await vault.checkPassword(msg.password) };
    case 'vault.changePassword':
      await vault.changePassword(msg.oldPassword, msg.newPassword);
      return { ok: true };
    case 'settings.get':
      await vault.loadSettings();
      return vault.settings;
    case 'settings.set': {
      const s = await vault.saveSettings(msg.patch || {});
      await scheduleAutoLock();
      broadcast('settings', s);
      return s;
    }

    /* ---- accounts ---- */
    case 'accounts.list': {
      requireUnlock();
      const list = vault.search(msg.query || '');
      const filtered = msg.group ? list.filter((a) => a.group === msg.group) : list;
      return filtered.map(publicAccount);
    }
    case 'accounts.codes': {
      requireUnlock();
      const list = msg.group ? vault.search('').filter((a) => a.group === msg.group) : vault.accounts;
      const codes = await vault.allCodes();
      const byId = new Map(codes.map((c) => [c.id, c]));
      return list.map((a) => ({ ...publicAccount(a), ...byId.get(a.id) }));
    }
    case 'accounts.add': {
      requireUnlock();
      const parsed = Vault.parseImport(msg.input);
      const created = await vault.add(parsed.map((p) => ({ ...p, group: msg.group || 'Default' })));
      broadcast('accounts', { added: created.length });
      return created.map(publicAccount);
    }
    case 'accounts.addManual': {
      requireUnlock();
      const created = await vault.add({ ...msg.account, group: msg.account.group || 'Default' });
      broadcast('accounts', { added: created.length });
      return created.map(publicAccount);
    }
    case 'accounts.remove':
      requireUnlock();
      await vault.remove(msg.id);
      broadcast('accounts', { removed: msg.id });
      return { ok: true };
    case 'accounts.update':
      requireUnlock();
      return publicAccount(await vault.update(msg.id, msg.patch));
    case 'accounts.revealSecret': {
      requireUnlock();
      const a = vault.find(msg.id);
      if (!a) throw new Error('account not found');
      return { secret: a.secret };
    }
    case 'accounts.uri':
      requireUnlock();
      return { uri: vault.uriFor(msg.id) };
    case 'accounts.verify':
      requireUnlock();
      return { valid: await vault.verify(msg.id, msg.code) };
    case 'accounts.bumpCounter':
      requireUnlock();
      await vault.bumpCounter(msg.id);
      return { ok: true };
    case 'accounts.genBackupCodes': {
      requireUnlock();
      const codes = Vault.generateBackupCodes(msg.n || 8);
      await vault.update(msg.id, { backupCodes: codes });
      return { codes };
    }
    case 'accounts.export': {
      requireUnlock();
      if (vault.settings.requirePasswordForExport) {
        const ok = await vault.checkPassword(msg.password);
        if (!ok) throw new Error('password required for export');
      }
      return vault.exportJSON();
    }
    case 'accounts.import': {
      requireUnlock();
      if (vault.settings.requirePasswordForExport) {
        const ok = await vault.checkPassword(msg.password);
        if (!ok) throw new Error('password required for import');
      }
      const n = await vault.importJSON(msg.json, { merge: msg.merge !== false });
      broadcast('accounts', { imported: n });
      return { count: n };
    }

    /* ---- page helpers ---- */
    case 'captureTab': {
      // Used by the content-script QR scanner. Requires activeTab (granted when
      // the user opens our popup / uses our context menu), so it only ever
      // captures a tab the user is actively working in.
      let tab = sender && sender.tab;
      if (!tab) {
        const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
        tab = active;
      }
      if (!tab || tab.windowId == null) throw new Error('no active tab to capture');
      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
      return { dataUrl };
    }
    case 'page.addDecoded': {
      requireUnlock();
      const parsed = Vault.parseImport(msg.input);
      const created = await vault.add(parsed);
      broadcast('accounts', { added: created.length });
      return { ok: true, added: created.length, first: created[0] ? created[0].issuer || created[0].account : null };
    }
    case 'page.matchCandidates': {
      // Content script asks: which accounts look like they belong to this page?
      if (!vault.isUnlocked) return { locked: true, candidates: [] };
      const host = String(msg.host || '').toLowerCase().replace(/^www\./, '');
      const root = host.split('.').slice(-2).join('.');
      const brand = root.split('.')[0];
      const scored = vault.accounts.map((a) => {
        const hay = `${a.issuer} ${a.account}`.toLowerCase();
        let score = 0;
        if (hay.includes(host)) score += 3;
        if (hay.includes(root)) score += 2;
        if (brand && hay.includes(brand)) score += 2;
        return { id: a.id, issuer: a.issuer, account: a.account, score };
      });
      const candidates = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score);
      if (candidates.length === 0) {
        // No brand match on this site. If the user keeps only a handful of
        // accounts, still offer them (labelled as a fallback) rather than
        // leaving the field dark — that is the "just show me my stuff" case.
        if (vault.accounts.length > 0 && vault.accounts.length <= 4) {
          return {
            locked: false,
            fallback: true,
            candidates: vault.accounts.map((a) => ({ id: a.id, issuer: a.issuer, account: a.account, score: 0 })),
          };
        }
        return { locked: false, candidates: [] };
      }
      return { locked: false, candidates };
    }
    case 'page.codeFor': {
      if (!vault.isUnlocked) throw new Error('locked');
      const r = await vault.code(msg.id);
      return { id: msg.id, code: r.code, remaining: r.remaining, period: r.period };
    }

    default:
      throw new Error(`unknown message type "${type}"`);
  }
}

function requireUnlock() {
  if (!vault.isUnlocked) throw new Error('vault is locked');
}

function publicAccount(a) {
  return {
    id: a.id,
    issuer: a.issuer,
    account: a.account,
    group: a.group,
    type: a.type,
    digits: a.digits,
    period: a.period,
    algorithm: a.algorithm,
    counter: a.counter,
    notes: a.notes,
    hasBackupCodes: a.backupCodes.length > 0,
    backupCodeCount: a.backupCodes.length,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}

/* ------------------------------ auto-lock ------------------------------ */

async function scheduleAutoLock() {
  try {
    await chrome.alarms.clear(AUTO_LOCK_ALARM);
    const m = vault.settings.autoLockMinutes;
    if (m && m > 0 && vault.isUnlocked) {
      await chrome.alarms.create(AUTO_LOCK_ALARM, { delayInMinutes: m });
    }
  } catch {
    /* alarms may be unavailable in tests */
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== AUTO_LOCK_ALARM) return;
  if (vault.isUnlocked && vault.shouldAutoLock()) {
    vault.lock();
    broadcast('status', status());
    broadcast('locked', { reason: 'auto-lock' });
  }
});

/* ------------------------------ niceties ------------------------------ */

// Context menu: add a selected otpauth:// URI or base32 secret.
const MENU_ID = 'np2fa-add-selection';
const MENU_SCAN = 'np2fa-scan-page';
function buildMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create(
      {
        id: MENU_ID,
        title: 'Add “%s” to Nerdy Prince 2FA',
        contexts: ['selection'],
      },
      () => void chrome.runtime.lastError
    );
    chrome.contextMenus.create(
      {
        id: MENU_SCAN,
        title: 'Scan this page for a 2FA QR code',
        contexts: ['page', 'image', 'selection'],
      },
      () => void chrome.runtime.lastError
    );
    chrome.contextMenus.create(
      {
        id: 'np2fa-open',
        title: 'Open Nerdy Prince 2FA',
        contexts: ['action'],
      },
      () => void chrome.runtime.lastError
    );
  });
}
chrome.runtime.onInstalled.addListener(() => {
  buildMenus();
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
});
chrome.runtime.onStartup.addListener(buildMenus);

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === MENU_ID && info.selectionText) {
    try {
      if (!vault.isUnlocked) {
        await chrome.action.openPopup?.();
        return;
      }
      const parsed = Vault.parseImport(info.selectionText);
      await vault.add(parsed);
      broadcast('accounts', { added: parsed.length });
      await chrome.action.openPopup?.();
    } catch (e) {
      // silently ignore unparseable selections
    }
  } else if (info.menuItemId === MENU_SCAN && tab && tab.id != null) {
    // Ask the page to show its in-page scanner overlay.
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'np2fa:scan-page' });
    } catch {
      // No content script (chrome:// page, PDF, etc.) — fall back to the popup.
      await chrome.action.openPopup?.();
    }
  } else if (info.menuItemId === 'np2fa-open') {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (active && chrome.sidePanel?.open) await chrome.sidePanel.open({ tabId: active.id });
  }
});

chrome.commands?.onCommand.addListener(async (command) => {
  if (command === 'open-side-panel') {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && chrome.sidePanel?.open) await chrome.sidePanel.open({ tabId: tab.id });
  }
});
