import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync, backup } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function dirSizeBytes(targetPath) {
  if (!fs.existsSync(targetPath)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    const full = path.join(targetPath, entry.name);
    if (entry.isDirectory()) total += dirSizeBytes(full);
    else if (entry.isFile()) {
      try { total += fs.statSync(full).size; } catch {}
    }
  }
  return total;
}

/**
 * Create a point-in-time SQLite + uploads snapshot with retention pruning.
 */
export async function runBackupSnapshot(dataDir, { maxKeep = 5 } = {}) {
  const resolvedDir = path.resolve(dataDir);
  const dbPath = path.join(resolvedDir, 'chotmau.sqlite');
  const postgres = process.env.DB_ENGINE === 'postgres';
  if (!postgres && !fs.existsSync(dbPath)) {
    throw new Error(`Chưa có database tại ${dbPath}`);
  }

  const backupsRoot = process.env.BACKUP_DIR
    ? path.resolve(process.env.BACKUP_DIR)
    : path.join(resolvedDir, 'backups');
  fs.mkdirSync(backupsRoot, { recursive: true });
  const stamp = new Date().toISOString().replaceAll(':', '-').replace('.', '-').slice(0, 23);
  const backupDir = path.join(backupsRoot, stamp);
  fs.mkdirSync(backupDir, { recursive: true });

  if (postgres) {
    await promisify(execFile)('pg_dump', ['-w', '-Fc', '-f', path.join(backupDir, 'postgres.dump')], {
      env: { ...process.env, PGDATABASE: process.env.DATABASE_URL || process.env.PGDATABASE },
    });
  } else {
    const sourceDb = new DatabaseSync(dbPath, { readOnly: true });
    try {
      await backup(sourceDb, path.join(backupDir, 'chotmau.sqlite'));
    } finally {
      sourceDb.close();
    }
  }

  const uploadsDir = path.join(resolvedDir, 'uploads');
  if (fs.existsSync(uploadsDir)) {
    fs.cpSync(uploadsDir, path.join(backupDir, 'uploads'), { recursive: true });
  }

  // Prune old snapshots beyond retention limit
  const keepCount = Math.max(1, Number(maxKeep) || 5);
  const entries = fs.readdirSync(backupsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
    .reverse();

  let prunedCount = 0;
  for (const oldName of entries.slice(keepCount)) {
    fs.rmSync(path.join(backupsRoot, oldName), { recursive: true, force: true });
    prunedCount += 1;
  }

  return {
    name: stamp,
    backupDir,
    sizeBytes: dirSizeBytes(backupDir),
    prunedCount,
    totalSnapshots: Math.min(entries.length, keepCount),
  };
}

export function listBackups(dataDir) {
  const backupsRoot = process.env.BACKUP_DIR
    ? path.resolve(process.env.BACKUP_DIR)
    : path.join(path.resolve(dataDir), 'backups');
  if (!fs.existsSync(backupsRoot)) return [];
  return fs.readdirSync(backupsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const full = path.join(backupsRoot, d.name);
      let createdAt = '';
      try { createdAt = fs.statSync(full).mtime.toISOString(); } catch {}
      return {
        name: d.name,
        sizeBytes: dirSizeBytes(full),
        created_at: createdAt,
      };
    })
    .sort((a, b) => b.name.localeCompare(a.name));
}

/**
 * Restore a snapshot backup into targetDataDir and verify SQLite integrity.
 */
export function restoreBackupSnapshot(backupDir, targetDataDir) {
  const srcBackup = path.resolve(backupDir);
  const dump = path.join(srcBackup, 'postgres.dump');
  if (fs.existsSync(dump)) {
    const target = process.env.PGRESTORE_DATABASE;
    if (!target) throw new Error('PGRESTORE_DATABASE must name a separate empty database');
    const dest = path.resolve(targetDataDir);
    if (fs.existsSync(dest) && fs.readdirSync(dest).length) throw new Error('Restore directory must be empty');
    execFileSync('pg_restore', ['-w', '--exit-on-error', '--single-transaction', '-d', target, dump]);
    fs.mkdirSync(dest, { recursive: true });
    const uploads = path.join(srcBackup, 'uploads');
    if (fs.existsSync(uploads)) fs.cpSync(uploads, path.join(dest, 'uploads'), { recursive: true });
    return { ok: true, integrity: 'ok', targetDir: dest, sizeBytes: dirSizeBytes(dest) };
  }
  const srcDbPath = path.join(srcBackup, 'chotmau.sqlite');
  if (!fs.existsSync(srcDbPath)) {
    throw new Error(`Không tìm thấy file database backup tại ${srcDbPath}`);
  }

  // Verify snapshot integrity before touching target directory
  const checkSrc = new DatabaseSync(srcDbPath, { readOnly: true });
  try {
    const integrity = checkSrc.prepare('PRAGMA integrity_check;').get();
    if (!integrity || integrity.integrity_check !== 'ok') {
      throw new Error('File backup không toàn vẹn (integrity_check failed)');
    }
  } finally {
    checkSrc.close();
  }

  const destDir = path.resolve(targetDataDir);
  fs.mkdirSync(destDir, { recursive: true });
  for (const suffix of ['', '-wal', '-shm']) {
    const p = path.join(destDir, `chotmau.sqlite${suffix}`);
    if (fs.existsSync(p)) fs.rmSync(p, { force: true });
  }

  const destDbPath = path.join(destDir, 'chotmau.sqlite');
  fs.copyFileSync(srcDbPath, destDbPath);

  const srcUploads = path.join(srcBackup, 'uploads');
  const destUploads = path.join(destDir, 'uploads');
  if (fs.existsSync(destUploads)) {
    fs.rmSync(destUploads, { recursive: true, force: true });
  }
  let fileCount = 0;
  if (fs.existsSync(srcUploads)) {
    fs.cpSync(srcUploads, destUploads, { recursive: true });
    const countFiles = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) countFiles(path.join(dir, entry.name));
        else if (entry.isFile()) fileCount += 1;
      }
    };
    countFiles(destUploads);
  }

  const checkDest = new DatabaseSync(destDbPath, { readOnly: true });
  let destIntegrity = '';
  try {
    destIntegrity = checkDest.prepare('PRAGMA integrity_check;').get()?.integrity_check || '';
  } finally {
    checkDest.close();
  }
  if (destIntegrity !== 'ok') {
    throw new Error('Khôi phục thất bại: DB sau khi copy không qua kiểm tra toàn vẹn');
  }

  return {
    ok: true,
    integrity: destIntegrity,
    targetDir: destDir,
    fileCount,
    sizeBytes: dirSizeBytes(destDir),
  };
}

if (process.argv[1] === __filename) {
  const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(rootDir, 'data');
  const restoreFlagIdx = process.argv.indexOf('--restore');
  try {
    if (restoreFlagIdx !== -1) {
      const targetSnapshot = process.argv[restoreFlagIdx + 1];
      if (!targetSnapshot) {
        throw new Error('Thiếu đường dẫn snapshot. Dùng: node src/backup.js --restore <thu_muc_snapshot>');
      }
      const res = restoreBackupSnapshot(targetSnapshot, dataDir);
      console.log(`Đã khôi phục dữ liệu thành công vào ${res.targetDir} (integrity=${res.integrity}, ${res.fileCount} files)`);
    } else {
      const res = await runBackupSnapshot(dataDir, { maxKeep: Number(process.env.BACKUP_RETENTION || 5) });
      console.log(`Đã sao lưu dữ liệu thành công tại: ${res.backupDir} (Giữ ${res.totalSnapshots} bản, đã dọn ${res.prunedCount} bản cũ)`);
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
