// Photos on this phone: those that wait to be sent, and the ones already
// opened, so that a note shows them again without a connection.

export interface Pictures {
  get(path: string): Promise<Uint8Array | undefined>;
  /** `waiting`: it is nowhere else yet. */
  put(path: string, bytes: Uint8Array, waiting: boolean): Promise<void>;
  sent(path: string): Promise<void>;
}

/** Beyond this, the ones opened longest ago go. Never one that waits. */
const MOST = 80 << 20;
interface Kept { bytes: Uint8Array; waiting: boolean; at: number }

const done = <T>(request: IDBRequest<T>) => new Promise<T>((yes, no) => {
  request.onsuccess = () => yes(request.result);
  request.onerror = () => no(request.error);
});
/** Written for good, not only accepted. */
const saved = (work: IDBTransaction) => new Promise<void>((yes, no) => {
  work.oncomplete = () => yes();
  work.onabort = work.onerror = () => no(work.error);
});

export class PhonePictures implements Pictures {
  private db?: Promise<IDBDatabase>;

  constructor(private repo: string) {}

  private async store(mode: IDBTransactionMode) {
    this.db ??= (() => {
      const open = indexedDB.open('hyvault.pictures', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('pictures');
      return done(open);
    })();
    this.db.catch(() => { this.db = undefined; });
    const work = (await this.db).transaction('pictures', mode);
    return { pictures: work.objectStore('pictures'), work };
  }

  private key(path: string) { return `${this.repo}:${path}`; }

  async get(path: string) {
    const { pictures } = await this.store('readonly');
    return (await done<Kept | undefined>(pictures.get(this.key(path))))?.bytes;
  }

  async put(path: string, bytes: Uint8Array, waiting: boolean) {
    const { pictures, work } = await this.store('readwrite');
    pictures.put({ bytes, waiting, at: Date.now() } satisfies Kept, this.key(path));
    await saved(work);
    if (!waiting) await this.trim();
  }

  async sent(path: string) {
    const { pictures, work } = await this.store('readwrite');
    const kept = await done<Kept | undefined>(pictures.get(this.key(path)));
    if (kept) pictures.put({ ...kept, waiting: false }, this.key(path));
    await saved(work);
  }

  private async trim() {
    const { pictures, work } = await this.store('readwrite');
    const all: Array<{ key: IDBValidKey; at: number; size: number; waiting: boolean }> = [];
    const walk = pictures.openCursor();
    walk.onsuccess = () => {
      const cursor = walk.result;
      if (cursor) {
        const { bytes, at, waiting } = cursor.value as Kept;
        all.push({ key: cursor.key, at, size: bytes.length, waiting });
        cursor.continue();
        return;
      }
      let total = all.reduce((sum, p) => sum + p.size, 0);
      for (const p of all.filter((p) => !p.waiting).sort((a, b) => a.at - b.at)) {
        if (total <= MOST) break;
        pictures.delete(p.key);
        total -= p.size;
      }
    };
    await saved(work);
  }
}
