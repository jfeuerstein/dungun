/**
 * Persistence for the meta save (src/sim/meta.ts): IndexedDB, falling back to localStorage, and to
 * memory where neither works (private windows, tests). Writes are debounced. A home-screen install is
 * exempt from Safari's storage eviction, and the store asks for persistence anyway. The whole save can
 * be exported as a code and imported back (a backup, or moving devices).
 */
import { migrate, type SaveData } from '../sim/meta';

const DB = 'hollowdelve';
const STORE = 'kv';
const KEY = 'save';
const LS_KEY = 'hd.save';

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch (_e) {
      resolve(null);
    }
  });
}

function idbGet(db: IDBDatabase): Promise<unknown> {
  return new Promise((resolve) => {
    try {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    } catch (_e) {
      resolve(undefined);
    }
  });
}

function idbPut(db: IDBDatabase, value: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (_e) {
      resolve(false);
    }
  });
}

export interface SaveStore {
  load(): Promise<SaveData>;
  /** Write soon (debounced). */
  save(s: SaveData): void;
  /** Write now (e.g. the page is hiding). */
  flush(): Promise<void>;
  exportCode(s: SaveData): string;
  importCode(code: string): SaveData | null;
  /** 'idb', 'local' or 'memory'. */
  readonly kind: string;
}

export function encodeSave(s: SaveData): string {
  const json = JSON.stringify(s);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return 'HDSAVE1:' + btoa(bin);
}

export function decodeSave(code: string): SaveData | null {
  const c = code.trim();
  if (!c.startsWith('HDSAVE1:')) return null;
  try {
    const bin = atob(c.slice(8));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return migrate(JSON.parse(new TextDecoder().decode(bytes)));
  } catch (_e) {
    return null;
  }
}

export function createSaveStore(opts: { memoryOnly?: boolean } = {}): SaveStore {
  let db: IDBDatabase | null = null;
  let kind = 'memory';
  let pending: SaveData | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const write = async (s: SaveData): Promise<void> => {
    if (opts.memoryOnly) return;
    const json = JSON.stringify(s);
    if (db && (await idbPut(db, json))) return;
    try {
      localStorage.setItem(LS_KEY, json);
    } catch (_e) {
      /* nowhere to keep it */
    }
  };

  return {
    get kind() {
      return kind;
    },
    async load() {
      if (opts.memoryOnly) return migrate(null);
      db = await openDb();
      let raw: unknown;
      if (db) {
        const v = await idbGet(db);
        if (typeof v === 'string') {
          raw = JSON.parse(v);
          kind = 'idb';
        } else if (v === undefined) kind = 'idb';
      }
      if (raw === undefined) {
        try {
          const v = localStorage.getItem(LS_KEY);
          if (v) {
            raw = JSON.parse(v);
            if (!db) kind = 'local';
          } else if (!db) kind = 'local';
        } catch (_e) {
          /* blocked storage */
        }
      }
      try {
        const nav = navigator as Navigator & { storage?: { persist?: () => Promise<boolean> } };
        void nav.storage?.persist?.().catch(() => false);
      } catch (_e) {
        /* no storage manager */
      }
      return migrate(raw);
    },
    save(s) {
      pending = s;
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        const p = pending;
        pending = null;
        if (p) void write(p);
      }, 400);
    },
    async flush() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      const p = pending;
      pending = null;
      if (p) await write(p);
    },
    exportCode: encodeSave,
    importCode: decodeSave,
  };
}
