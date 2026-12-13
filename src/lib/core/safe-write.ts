import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, openSync } from "node:fs";

// THE one place every user-layer write goes through. The core's #1 historical
// pain was data-loss (#649/#704/#920/#958); these guards make a web write
// crash-safe + non-clobbering by construction:
//   - atomic: write a UNIQUE temp file (pid + uuid → no concurrent-write race on
//     a single long-lived Next pid) in the SAME dir, then rename (atomic on POSIX),
//     so a kill mid-write can never truncate the real file. The temp file is also
//     fsynced before rename: POSIX rename is atomic but NOT durable until the
//     written bytes hit disk, so a power loss could otherwise swap good data for
//     an empty file.

export function atomicWrite(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${randomUUID()}`;
  fs.writeFileSync(tmp, content, "utf8");
  fsyncFile(tmp);
  fs.renameSync(tmp, file);
}

/** Flush a written temp file to stable storage before its atomic rename. */
function fsyncFile(file: string): void {
  const fd = openSync(file, "r+");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Atomic owner-only write for local secrets and private correspondence. */
export function atomicWritePrivate(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${randomUUID()}`;
  try {
    fs.writeFileSync(tmp, content, { encoding: "utf8", mode: 0o600 });
    fs.chmodSync(tmp, 0o600);
    fsyncFile(tmp);
    fs.renameSync(tmp, file);
  } catch (error) {
    try { fs.unlinkSync(tmp); } catch { /* best effort cleanup */ }
    throw error;
  }
}

/** Atomic owner-only write for private binary material such as offer PDFs. */
export function atomicWritePrivateBytes(file: string, content: Uint8Array): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${randomUUID()}`;
  try {
    fs.writeFileSync(tmp, content, { mode: 0o600 });
    fs.chmodSync(tmp, 0o600);
    fsyncFile(tmp);
    fs.renameSync(tmp, file);
  } catch (error) {
    try { fs.unlinkSync(tmp); } catch { /* best effort cleanup */ }
    throw error;
  }
}

/** Keep at most `keep` recent `.bak-*` snapshots for `file` so frequent
 * durable writes cannot accumulate hundreds of stale backup files on disk. */
export function pruneFileBackups(file: string, keep = 5): number {
  const maxKeep = Math.max(1, Math.floor(keep));
  try {
    const dir = path.dirname(file);
    const prefix = `${path.basename(file)}.bak-`;
    const entries = fs.readdirSync(dir)
      .filter((name) => name.startsWith(prefix))
      .map((name) => {
        const fullPath = path.join(dir, name);
        let mtimeMs = 0;
        try { mtimeMs = fs.statSync(fullPath).mtimeMs; } catch { /* ignore */ }
        return { name, fullPath, mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));
    let removed = 0;
    for (const stale of entries.slice(maxKeep)) {
      try {
        fs.unlinkSync(stale.fullPath);
        removed += 1;
      } catch {
        /* best effort */
      }
    }
    return removed;
  } catch {
    return 0;
  }
}

/** Sweep all `.bak-*` snapshots in a directory, retaining `keepPerTarget` per base file. */
export function pruneDirectoryBackups(dir: string, keepPerTarget = 5): number {
  try {
    const bases = new Set<string>();
    for (const name of fs.readdirSync(dir)) {
      const idx = name.indexOf(".bak-");
      if (idx > 0) bases.add(path.join(dir, name.slice(0, idx)));
    }
    let total = 0;
    for (const base of bases) total += pruneFileBackups(base, keepPerTarget);
    return total;
  } catch {
    return 0;
  }
}

/** Owner-only equivalent of atomicWriteWithBackup for private user material. */
export function atomicWritePrivateWithBackup(file: string, content: string): string | null {
  let backupPath: string | null = null;
  let current: string | null = null;
  try {
    current = fs.readFileSync(file, "utf8");
  } catch (error) {
    // Only a missing original is a first write. Permission and I/O failures
    // must stop replacement because the existing material was not preserved.
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (current !== null && current.length > 0) {
    const ts = new Date().toISOString().replace(/[:.]/g, "-");
    backupPath = `${file}.bak-${ts}-${randomUUID()}`;
    fs.writeFileSync(backupPath, current, { encoding: "utf8", mode: 0o600, flag: "wx" });
    fs.chmodSync(backupPath, 0o600);
    fsyncFile(backupPath);
  }
  atomicWritePrivate(file, content);
  if (backupPath) pruneFileBackups(file, 5);
  return backupPath;
}

/** Snapshot the file (if it has content) to a timestamped .bak before a write. */
export function backup(file: string): string | null {
  try {
    const cur = fs.readFileSync(file, "utf8");
    if (!cur.trim()) return null;
    const ts = new Date().toISOString().replace(/[:.]/g, "-");
    const bak = `${file}.bak-${ts}`;
    fs.writeFileSync(bak, cur, "utf8");
    return bak;
  } catch {
    return null; // no prior file → nothing to back up
  }
}

/** Atomic write that first backs up any existing content. Returns the backup path. */
export function atomicWriteWithBackup(file: string, content: string): string | null {
  const bak = backup(file);
  atomicWrite(file, content);
  if (bak) pruneFileBackups(file, 5);
  return bak;
}
