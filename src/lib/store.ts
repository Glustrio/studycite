// ─────────────────────────────────────────────────────────────────────────────
// Source storage.
//
// Default: an in-process store backed by a JSON file on local disk
// (./.studycite-store/sources.json). This makes the app run end-to-end with
// zero external setup — good for dev and for a portfolio demo.
//
// PLACEHOLDER for production: swap this module's implementation for S3 +
// a database (Postgres/Supabase). The StoreProvider interface is the seam;
// see SETUP.md → Storage. Callers only use the interface, so nothing else
// changes.
//
// Server-only.
// ─────────────────────────────────────────────────────────────────────────────

import { promises as fs } from "node:fs";
import path from "node:path";
import type { SourceDoc } from "./types";

export interface StoreProvider {
  put(doc: SourceDoc): Promise<void>;
  get(id: string): Promise<SourceDoc | null>;
  list(): Promise<SourceDoc[]>;
  delete(id: string): Promise<void>;
}

const STORE_DIR = path.join(process.cwd(), ".studycite-store");
const STORE_FILE = path.join(STORE_DIR, "sources.json");

class LocalDiskStore implements StoreProvider {
  private cache: Map<string, SourceDoc> | null = null;

  private async load(): Promise<Map<string, SourceDoc>> {
    if (this.cache) return this.cache;
    try {
      const raw = await fs.readFile(STORE_FILE, "utf8");
      const arr = JSON.parse(raw) as SourceDoc[];
      this.cache = new Map(arr.map((d) => [d.id, d]));
    } catch {
      this.cache = new Map();
    }
    return this.cache;
  }

  private async persist(): Promise<void> {
    if (!this.cache) return;
    await fs.mkdir(STORE_DIR, { recursive: true });
    const arr = [...this.cache.values()];
    await fs.writeFile(STORE_FILE, JSON.stringify(arr), "utf8");
  }

  async put(doc: SourceDoc): Promise<void> {
    const cache = await this.load();
    cache.set(doc.id, doc);
    await this.persist();
  }

  async get(id: string): Promise<SourceDoc | null> {
    const cache = await this.load();
    return cache.get(id) ?? null;
  }

  async list(): Promise<SourceDoc[]> {
    const cache = await this.load();
    return [...cache.values()];
  }

  async delete(id: string): Promise<void> {
    const cache = await this.load();
    cache.delete(id);
    await this.persist();
  }
}

// Singleton, selected by env. Only "local" implemented; other values throw a
// clear error pointing at SETUP.md rather than silently misbehaving.
function makeStore(): StoreProvider {
  const provider = process.env.STORAGE_PROVIDER || "local";
  if (provider === "local") return new LocalDiskStore();
  throw new Error(
    `STORAGE_PROVIDER="${provider}" is not implemented. Use "local", or wire up a provider per SETUP.md → Storage.`,
  );
}

let _store: StoreProvider | null = null;
export function getStore(): StoreProvider {
  if (!_store) _store = makeStore();
  return _store;
}
