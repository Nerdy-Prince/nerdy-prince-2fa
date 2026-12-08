// Nerdy Prince 2FA — thin storage adapter.
// Browser: chrome.storage.local (persistent) + chrome.storage.session (memory-only).
// Tests/Node: in-memory Map backend with the same async surface.

function makeChromeBackend() {
  const area = (storage) => ({
    async get(key) {
      const o = await storage.get(key);
      return o ? o[key] : undefined;
    },
    async set(key, value) {
      await storage.set({ [key]: value });
    },
    async remove(key) {
      await storage.remove(key);
    },
  });
  return {
    persistent: area(chrome.storage.local),
    session: area(chrome.storage.session),
  };
}

function makeMemoryBackend() {
  const make = () => {
    const m = new Map();
    return {
      async get(k) {
        return m.get(k);
      },
      async set(k, v) {
        m.set(k, v);
      },
      async remove(k) {
        m.delete(k);
      },
      _map: m,
    };
  };
  return { persistent: make(), session: make() };
}

export function createStore(backend) {
  const b = backend || (typeof chrome !== 'undefined' && chrome.storage ? makeChromeBackend() : makeMemoryBackend());
  return {
    /** Persistent (encrypted vault, settings). */
    async read(key) {
      return b.persistent.get(key);
    },
    async write(key, value) {
      return b.persistent.set(key, value);
    },
    async drop(key) {
      return b.persistent.remove(key);
    },
    /** Session (memory-only, cleared when the browser closes). */
    async sessionRead(key) {
      return b.session.get(key);
    },
    async sessionWrite(key, value) {
      return b.session.set(key, value);
    },
    async sessionDrop(key) {
      return b.session.remove(key);
    },
    backend: b,
  };
}

export const memoryBackend = makeMemoryBackend;
