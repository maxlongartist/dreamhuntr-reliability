import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { atomicWritePrivate, atomicWritePrivateBytes, atomicWritePrivateWithBackup } from "../../src/lib/core/safe-write.ts";

test("private atomic writes create and replace owner-only files", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hunt-private-write-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "nested", "reply.json");
  atomicWritePrivate(file, "first");
  assert.equal(fs.readFileSync(file, "utf8"), "first");
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  atomicWritePrivate(file, "second");
  assert.equal(fs.readFileSync(file, "utf8"), "second");
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ["reply.json"]);
});

test("private binary writes preserve bytes and owner-only permissions", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hunt-private-bytes-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "offer.pdf");
  atomicWritePrivateBytes(file, new Uint8Array([0, 1, 2, 255]));
  assert.deepEqual([...fs.readFileSync(file)], [0, 1, 2, 255]);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test("private backup writes preserve the previous artifact with owner-only permissions", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hunt-private-backup-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "prep.md");
  atomicWritePrivate(file, "manual notes\n");
  const backup = atomicWritePrivateWithBackup(file, "generated prep\n");
  assert.ok(backup);
  assert.equal(fs.readFileSync(backup, "utf8"), "manual notes\n");
  assert.equal(fs.statSync(backup).mode & 0o777, 0o600);
  assert.equal(fs.readFileSync(file, "utf8"), "generated prep\n");
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test("failed private backup leaves the original untouched", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hunt-backup-failure-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "prep.md");
  fs.writeFileSync(file, "irreplaceable manual notes");
  const originalWrite = fs.writeFileSync;
  const mocked = t.mock.method(fs, "writeFileSync", (target, ...args) => {
    if (String(target).includes(".bak-")) throw Object.assign(new Error("Backup denied"), { code: "EACCES" });
    return originalWrite(target, ...args);
  });
  assert.throws(() => atomicWritePrivateWithBackup(file, "replacement"), /Backup denied/);
  mocked.mock.restore();
  assert.equal(fs.readFileSync(file, "utf8"), "irreplaceable manual notes");
});

test("private backups retain distinct versions within the same timestamp", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hunt-backup-collision-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  t.mock.method(Date.prototype, "toISOString", () => "2026-10-30T12:00:00.000Z");
  const file = path.join(root, "prep.md");
  assert.equal(atomicWritePrivateWithBackup(file, "first"), null);
  const firstBackup = atomicWritePrivateWithBackup(file, "second");
  const secondBackup = atomicWritePrivateWithBackup(file, "third");
  assert.notEqual(firstBackup, secondBackup);
  assert.equal(fs.readFileSync(firstBackup, "utf8"), "first");
  assert.equal(fs.readFileSync(secondBackup, "utf8"), "second");
});

test("unreadable originals are not treated as absent", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hunt-backup-unreadable-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "prep.md");
  fs.writeFileSync(file, "manual notes");
  const originalRead = fs.readFileSync;
  const mocked = t.mock.method(fs, "readFileSync", (target, ...args) => {
    if (target === file) throw Object.assign(new Error("Read denied"), { code: "EACCES" });
    return originalRead(target, ...args);
  });
  assert.throws(() => atomicWritePrivateWithBackup(file, "replacement"), /Read denied/);
  mocked.mock.restore();
  assert.equal(fs.readFileSync(file, "utf8"), "manual notes");
});
