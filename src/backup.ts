import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { rootDir } from './paths.js';

const __filename = fileURLToPath(import.meta.url);

function dirSizeBytes(targetPath: string): number {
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

const SNAPSHOT_NAME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}(?:-[a-zA-Z0-9]{6})?$/;

function listSnapshotNames(backupsRoot: string) {
  if (!fs.existsSync(backupsRoot)) return [];
  return fs.readdirSync(backupsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && SNAPSHOT_NAME_RE.test(d.name)
      && fs.existsSync(path.join(backupsRoot, d.name, 'postgres.dump')))
    .map((d) => d.name)
    .sort()
    .reverse();
}

export async function runBackupSnapshot(dataDir: string, { maxKeep = 5 } = {}) {
  const resolvedDir = path.resolve(dataDir);
  const backupsRoot = process.env.BACKUP_DIR
    ? path.resolve(process.env.BACKUP_DIR)
    : path.join(resolvedDir, 'backups');
  fs.mkdirSync(backupsRoot, { recursive: true });
  const stamp = new Date().toISOString().replaceAll(':', '-').replace('.', '-').slice(0, 23);
  const staging = fs.mkdtempSync(path.join(backupsRoot, '.pending-'));
  const name = stamp + '-' + path.basename(staging).slice(-6);
  const backupDir = path.join(backupsRoot, name);
  try {
    const dumpArgs = ['-w', '-Fc', '-f', path.join(staging, 'postgres.dump')];
    if (process.env.DATABASE_URL) dumpArgs.push('--dbname', process.env.DATABASE_URL);
    try {
      await promisify(execFile)('pg_dump', dumpArgs);
    } catch (error) {
      throw new Error(`pg_dump thất bại (mã ${(error instanceof Error && 'code' in error ? error.code : 'unknown')})`);
    }
    const uploads = path.join(resolvedDir, 'uploads');
    if (fs.existsSync(uploads)) fs.cpSync(uploads, path.join(staging, 'uploads'), { recursive: true });
    fs.renameSync(staging, backupDir);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }

  const keepCount = Math.max(1, Number(maxKeep) || 5);
  const entries = listSnapshotNames(backupsRoot);

  let prunedCount = 0;
  for (const oldName of entries.slice(keepCount)) {
    fs.rmSync(path.join(backupsRoot, oldName), { recursive: true, force: true });
    prunedCount += 1;
  }

  return {
    name,
    backupDir,
    sizeBytes: dirSizeBytes(backupDir),
    prunedCount,
    totalSnapshots: Math.min(entries.length, keepCount),
  };
}

export function listBackups(dataDir: string) {
  const backupsRoot = process.env.BACKUP_DIR
    ? path.resolve(process.env.BACKUP_DIR)
    : path.join(path.resolve(dataDir), 'backups');
  return listSnapshotNames(backupsRoot).map((name) => {
    const full = path.join(backupsRoot, name);
    let createdAt = '';
    try { createdAt = fs.statSync(full).mtime.toISOString(); } catch {}
    return {
      name,
      sizeBytes: dirSizeBytes(full),
      created_at: createdAt,
    };
  });
}

export function restoreBackupSnapshot(backupDir: string, targetDataDir: string) {
  const dump = path.resolve(backupDir, 'postgres.dump');
  if (!fs.existsSync(dump)) throw new Error(`Không tìm thấy bản sao PostgreSQL tại ${dump}`);
  const target = process.env.PGRESTORE_DATABASE;
  if (!target) throw new Error('PGRESTORE_DATABASE must name a separate empty database');
  const dest = path.resolve(targetDataDir);
  if (fs.existsSync(dest) && fs.readdirSync(dest).length) throw new Error('Restore directory must be empty');
  fs.mkdirSync(dest, { recursive: true });
  const uploads = path.resolve(backupDir, 'uploads');
  const destUploads = path.join(dest, 'uploads');
  try {
    if (fs.existsSync(uploads)) fs.cpSync(uploads, destUploads, { recursive: true });
    execFileSync('pg_restore', ['-w', '--no-owner', '--no-acl', '--exit-on-error', '--single-transaction', '-d', target, dump]);
    const hasWorkspaces = execFileSync('psql', [
      '-X', '-w', '-v', 'ON_ERROR_STOP=1', '-t', '-A', '-d', target,
      '-c', "SELECT COALESCE(to_regclass('public.workspaces')::text, '')",
    ], { encoding: 'utf8' }).trim();
    if (!hasWorkspaces) {
      throw new Error('Hậu kiểm thất bại: thiếu bảng workspaces sau khi khôi phục');
    }
    const uploadPaths = execFileSync('psql', [
      '-X', '-w', '-v', 'ON_ERROR_STOP=1', '-t', '-A', '-d', target,
      '-c', "SELECT DISTINCT image_path FROM (SELECT image_path FROM versions UNION SELECT image_path FROM version_pages) u WHERE image_path LIKE '/uploads/%' AND image_path NOT LIKE '/uploads/demo-%'",
    ], { encoding: 'utf8' }).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    for (const imgPath of uploadPaths) {
      const fname = path.posix.basename(imgPath);
      if (fname && !fs.existsSync(path.join(destUploads, fname))) {
        throw new Error(`Hậu kiểm thất bại: thiếu tệp đính kèm ${fname} trong bản sao lưu`);
      }
    }
  } catch (error) {
    fs.rmSync(destUploads, { recursive: true, force: true });
    throw error;
  }
  return { ok: true, integrity: 'ok', targetDir: dest, sizeBytes: dirSizeBytes(dest) };
}

if (process.argv[1] === __filename) {
  const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(rootDir, 'data');
  const restoreFlagIdx = process.argv.indexOf('--restore');
  try {
    if (restoreFlagIdx !== -1) {
      const targetSnapshot = process.argv[restoreFlagIdx + 1];
      if (!targetSnapshot) {
        throw new Error('Thiếu đường dẫn snapshot. Dùng: pnpm backup -- --restore <thu_muc_snapshot>');
      }
      const res = restoreBackupSnapshot(targetSnapshot, dataDir);
      console.log(`Đã khôi phục dữ liệu thành công vào ${res.targetDir} (integrity=${res.integrity}, ${res.sizeBytes} bytes)`);
    } else {
      const res = await runBackupSnapshot(dataDir, { maxKeep: Number(process.env.BACKUP_RETENTION || 5) });
      console.log(`Đã sao lưu dữ liệu thành công tại: ${res.backupDir} (Giữ ${res.totalSnapshots} bản, đã dọn ${res.prunedCount} bản cũ)`);
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
