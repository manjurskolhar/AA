import '../helpers/env.js';
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { TEST_DATA_DIR } from '../helpers/env.js';
import { db } from '../../src/db.js';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src');
const PASS = 'correct horse battery staple';
const run = (script, args = [], env = {}) =>
  spawnSync(process.execPath, ['--no-warnings', path.join(SRC, script), ...args], {
    env: { ...process.env, DATA_DIR: TEST_DATA_DIR, ...env }, encoding: 'utf8',
  });
const backupDir = path.join(TEST_DATA_DIR, 'backups');
const backups = () => (fs.existsSync(backupDir) ? fs.readdirSync(backupDir).filter((f) => f.endsWith('.db.enc')).sort() : []);

describe('encrypted backup and restore', () => {
  before(() => {
    const c = db.prepare("INSERT INTO colleges (name) VALUES ('Backup College')").run().lastInsertRowid;
    const p = db.prepare("INSERT INTO programs (college_id, name, code) VALUES (?, 'Backup Program', 'BP')").run(c).lastInsertRowid;
    db.prepare("INSERT INTO students (student_no, name, phone, program_id) VALUES ('999000001', 'Secret Student', '+966599999999', ?)").run(p);
  });

  it('refuses to run without a passphrase of 12+ characters', () => {
    assert.notEqual(run('backup.js', [], { BACKUP_PASSPHRASE: '' }).status, 0);
    assert.notEqual(run('backup.js', [], { BACKUP_PASSPHRASE: 'short' }).status, 0);
    assert.equal(backups().length, 0);
  });

  it('writes a file that does not contain student data in readable form', () => {
    const r = run('backup.js', [], { BACKUP_PASSPHRASE: PASS });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(backups().length, 1);
    const file = path.join(backupDir, backups()[0]);
    const bytes = fs.readFileSync(file);
    assert.equal(bytes.subarray(0, 5).toString(), 'CSBK1');
    assert.ok(!bytes.includes(Buffer.from('Secret Student')));
    assert.ok(!bytes.includes(Buffer.from('SQLite format')));
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  });

  it('restores with the right passphrase', () => {
    const out = path.join(TEST_DATA_DIR, 'restored.db');
    const r = run('restore.js', [path.join(backupDir, backups()[0]), out], { BACKUP_PASSPHRASE: PASS });
    assert.equal(r.status, 0, r.stderr);
    const copy = new DatabaseSync(out, { readOnly: true });
    assert.equal(copy.prepare("SELECT name FROM students WHERE student_no = '999000001'").get().name, 'Secret Student');
    copy.close();
  });

  it('refuses a wrong passphrase', () => {
    const out = path.join(TEST_DATA_DIR, 'wrong.db');
    const r = run('restore.js', [path.join(backupDir, backups()[0]), out], { BACKUP_PASSPHRASE: 'wrong passphrase here' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /Wrong passphrase/);
    assert.equal(fs.existsSync(out), false);
  });

  it('detects a tampered backup', () => {
    const src = path.join(backupDir, backups()[0]);
    const bad = path.join(TEST_DATA_DIR, 'tampered.db.enc');
    const bytes = fs.readFileSync(src);
    bytes[bytes.length - 10] ^= 0xff;
    fs.writeFileSync(bad, bytes);
    const r = run('restore.js', [bad, path.join(TEST_DATA_DIR, 'tampered.db')], { BACKUP_PASSPHRASE: PASS });
    assert.notEqual(r.status, 0);
  });

  it('rejects a file that is not a backup', () => {
    const notBackup = path.join(TEST_DATA_DIR, 'plain.txt');
    fs.writeFileSync(notBackup, 'hello');
    const r = run('restore.js', [notBackup], { BACKUP_PASSPHRASE: PASS });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /Not a counselling backup/);
  });

  it('keeps only the newest BACKUP_KEEP files', () => {
    for (const stamp of ['20200101-0000', '20200102-0000', '20200103-0000']) {
      fs.writeFileSync(path.join(backupDir, `counselling-${stamp}.db.enc`), 'old');
    }
    const r = run('backup.js', [], { BACKUP_PASSPHRASE: PASS, BACKUP_KEEP: '2' });
    assert.equal(r.status, 0, r.stderr);
    const left = backups();
    assert.equal(left.length, 2);
    assert.ok(!left.includes('counselling-20200101-0000.db.enc'));
    assert.ok(!left.includes('counselling-20200102-0000.db.enc'));
    assert.match(left[1], /^counselling-\d{8}-\d{6}\.db\.enc$/, 'newest backup kept');
  });
});

describe('data folder', () => {
  it('is readable only by the server account', () => {
    assert.equal(fs.statSync(TEST_DATA_DIR).mode & 0o777, 0o700);
  });
});
