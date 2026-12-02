import { openPostgres } from './postgres/database.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth.js';

/**
 * Initialize SQLite database, schema, safe migrations, and demo workspace data.
 */
export function createDatabase(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const uploadsDir = path.join(dataDir, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });

  if (process.env.DB_ENGINE === 'postgres') {
    const db = openPostgres();
    seedDemoData(db, uploadsDir);
    return { db, uploadsDir };
  }
  const dbPath = path.join(dataDir, 'chotmau.sqlite');
  const db = new DatabaseSync(dbPath);

  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      tagline TEXT NOT NULL DEFAULT 'Xưởng In Ấn & Thiết Kế Chuyên Nghiệp',
      owner_email TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL DEFAULT '',
      plan TEXT NOT NULL DEFAULT 'free',
      plan_expires_at TEXT NOT NULL DEFAULT '',
      slug TEXT NOT NULL DEFAULT '',
      bank_bin TEXT NOT NULL DEFAULT '',
      bank_account TEXT NOT NULL DEFAULT '',
      bank_owner TEXT NOT NULL DEFAULT '',
      telegram_chat_id TEXT NOT NULL DEFAULT '',
      is_suspended INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workspace_members (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'staff',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      member_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS upgrade_requests (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      plan TEXT NOT NULL DEFAULT 'pro',
      term TEXT NOT NULL DEFAULT '1m',
      amount INTEGER NOT NULL DEFAULT 0,
      transfer_code TEXT NOT NULL DEFAULT '',
      contact_phone TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS billing_transactions (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      term TEXT NOT NULL DEFAULT '1m',
      amount INTEGER NOT NULL DEFAULT 0,
      days INTEGER NOT NULL DEFAULT 0,
      transfer_code TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      actor TEXT NOT NULL DEFAULT 'Admin',
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      share_token TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      client_name TEXT NOT NULL,
      client_phone TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'In ấn',
      status TEXT NOT NULL DEFAULT 'pending_review',
      approved_version_id TEXT,
      deposit_amount INTEGER NOT NULL DEFAULT 0,
      deposit_status TEXT NOT NULL DEFAULT 'none',
      deposit_reported_at TEXT NOT NULL DEFAULT '',
      spec_size TEXT NOT NULL DEFAULT '',
      spec_material TEXT NOT NULL DEFAULT '',
      spec_quantity TEXT NOT NULL DEFAULT '',
      spec_finishing TEXT NOT NULL DEFAULT '',
      install_address TEXT NOT NULL DEFAULT '',
      total_amount INTEGER NOT NULL DEFAULT 0,
      hide_price INTEGER NOT NULL DEFAULT 0,
      internal_note TEXT NOT NULL DEFAULT '',
      due_date TEXT NOT NULL DEFAULT '',
      watermark_enabled INTEGER NOT NULL DEFAULT 1,
      pin_hash TEXT NOT NULL DEFAULT '',
      completed_at TEXT NOT NULL DEFAULT '',
      payment_status TEXT NOT NULL DEFAULT 'unpaid',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS versions (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      version_number INTEGER NOT NULL,
      image_path TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      is_locked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS version_pages (
      id TEXT PRIMARY KEY,
      version_id TEXT NOT NULL,
      page_number INTEGER NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      image_path TEXT NOT NULL,
      FOREIGN KEY (version_id) REFERENCES versions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS annotations (
      id TEXT PRIMARY KEY,
      version_id TEXT NOT NULL,
      page_id TEXT NOT NULL DEFAULT '',
      pin_number INTEGER NOT NULL,
      x_percent REAL NOT NULL,
      y_percent REAL NOT NULL,
      author_name TEXT NOT NULL,
      author_role TEXT NOT NULL DEFAULT 'client',
      content TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL,
      FOREIGN KEY (version_id) REFERENCES versions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS annotation_replies (
      id TEXT PRIMARY KEY,
      annotation_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      author_role TEXT NOT NULL DEFAULT 'studio',
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (annotation_id) REFERENCES annotations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS approvals (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      approver_name TEXT NOT NULL,
      approver_phone TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      signature_data TEXT NOT NULL DEFAULT '',
      total_amount INTEGER NOT NULL DEFAULT 0,
      deposit_amount INTEGER NOT NULL DEFAULT 0,
      verification_code TEXT NOT NULL,
      approved_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (version_id) REFERENCES versions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      action TEXT NOT NULL,
      actor TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
  `);

  ensureMigrations(db);
  seedDemoData(db, uploadsDir);
  return { db, uploadsDir };
}

function ensureColumns(db, table, additions) {
  const cols = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
  for (const [col, def] of additions) {
    if (!cols.has(col)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def};`);
    }
  }
}

function ensureMigrations(db) {
  ensureColumns(db, 'workspaces', [
    ['owner_email', "TEXT NOT NULL DEFAULT ''"],
    ['password_hash', "TEXT NOT NULL DEFAULT ''"],
    ['plan', "TEXT NOT NULL DEFAULT 'free'"],
    ['plan_expires_at', "TEXT NOT NULL DEFAULT ''"],
    ['slug', "TEXT NOT NULL DEFAULT ''"],
    ['bank_bin', "TEXT NOT NULL DEFAULT ''"],
    ['bank_account', "TEXT NOT NULL DEFAULT ''"],
    ['bank_owner', "TEXT NOT NULL DEFAULT ''"],
    ['telegram_chat_id', "TEXT NOT NULL DEFAULT ''"],
    ['is_suspended', 'INTEGER NOT NULL DEFAULT 0'],
  ]);
  ensureColumns(db, 'upgrade_requests', [
    ['term', "TEXT NOT NULL DEFAULT '1m'"],
    ['amount', 'INTEGER NOT NULL DEFAULT 0'],
    ['transfer_code', "TEXT NOT NULL DEFAULT ''"],
    ['updated_at', "TEXT NOT NULL DEFAULT ''"],
  ]);
  ensureColumns(db, 'sessions', [['member_id', "TEXT NOT NULL DEFAULT ''"]]);
  ensureColumns(db, 'annotations', [['page_id', "TEXT NOT NULL DEFAULT ''"]]);
  ensureColumns(db, 'projects', [
    ['deposit_amount', 'INTEGER NOT NULL DEFAULT 0'],
    ['deposit_status', "TEXT NOT NULL DEFAULT 'none'"],
    ['deposit_reported_at', "TEXT NOT NULL DEFAULT ''"],
    ['spec_size', "TEXT NOT NULL DEFAULT ''"],
    ['spec_material', "TEXT NOT NULL DEFAULT ''"],
    ['spec_quantity', "TEXT NOT NULL DEFAULT ''"],
    ['spec_finishing', "TEXT NOT NULL DEFAULT ''"],
    ['install_address', "TEXT NOT NULL DEFAULT ''"],
    ['total_amount', 'INTEGER NOT NULL DEFAULT 0'],
    ['hide_price', 'INTEGER NOT NULL DEFAULT 0'],
    ['internal_note', "TEXT NOT NULL DEFAULT ''"],
    ['due_date', "TEXT NOT NULL DEFAULT ''"],
    ['watermark_enabled', 'INTEGER NOT NULL DEFAULT 1'],
    ['pin_hash', "TEXT NOT NULL DEFAULT ''"],
    ['completed_at', "TEXT NOT NULL DEFAULT ''"],
    ['payment_status', "TEXT NOT NULL DEFAULT 'unpaid'"],
  ]);
  ensureColumns(db, 'billing_transactions', [['bank_reference', "TEXT NOT NULL DEFAULT ''"]]);
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_bank_reference ON billing_transactions(bank_reference) WHERE bank_reference <> ''");
  ensureColumns(db, 'approvals', [
    ['total_amount', 'INTEGER NOT NULL DEFAULT 0'],
    ['deposit_amount', 'INTEGER NOT NULL DEFAULT 0'],
  ]);
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso());
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_workspaces_email ON workspaces(owner_email) WHERE owner_email <> '';");

  // Backfill workspace_members owner row for legacy workspaces
  const workspaces = db.prepare('SELECT * FROM workspaces').all();
  for (const ws of workspaces) {
    if (!ws.owner_email) continue;
    const hasOwner = db
      .prepare("SELECT id FROM workspace_members WHERE workspace_id = ? AND role = 'owner' LIMIT 1")
      .get(ws.id);
    if (!hasOwner) {
      db.prepare(`
        INSERT OR IGNORE INTO workspace_members (id, workspace_id, name, email, password_hash, role, is_active, created_at)
        VALUES (?, ?, ?, ?, ?, 'owner', 1, ?)
      `).run(`mem_${ws.id}`, ws.id, ws.name, ws.owner_email, ws.password_hash, ws.created_at || nowIso());
    }
  }

  // Backfill version_pages for legacy single-image versions
  const legacyVers = db
    .prepare('SELECT v.* FROM versions v WHERE NOT EXISTS (SELECT 1 FROM version_pages vp WHERE vp.version_id = v.id)')
    .all();
  for (const v of legacyVers) {
    const pageId = `pg_${v.id}_1`;
    db.prepare('INSERT INTO version_pages (id, version_id, page_number, label, image_path) VALUES (?, ?, 1, ?, ?)')
      .run(pageId, v.id, 'Trang 1', v.image_path);
    db.prepare("UPDATE annotations SET page_id = ? WHERE version_id = ? AND page_id = ''")
      .run(pageId, v.id);
  }
}

function nowIso() {
  return new Date().toISOString();
}

function uid(prefix = '') {
  return `${prefix}${crypto.randomBytes(6).toString('hex')}`;
}

function writeSampleSvg(uploadsDir, filename, svgContent) {
  const fullPath = path.join(uploadsDir, filename);
  if (!fs.existsSync(fullPath)) {
    fs.writeFileSync(fullPath, svgContent, 'utf8');
  }
  return `/uploads/${filename}`;
}

function ensureDemoAssets(uploadsDir) {
  const signV1Path = writeSampleSvg(uploadsDir, 'demo-banghieu-v1.svg', `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 720">
      <rect width="1200" height="720" fill="#1e293b"/>
      <rect x="60" y="90" width="1080" height="440" rx="24" fill="#fef3c7" stroke="#f59e0b" stroke-width="8"/>
      <text x="600" y="255" text-anchor="middle" font-family="sans-serif" font-size="78" font-weight="800" fill="#92400e">TRÀ SỮA MÂY</text>
      <text x="600" y="330" text-anchor="middle" font-family="sans-serif" font-size="32" font-weight="600" fill="#b45309">VỊ NGON TỪ LÁ TRÀ TƯƠI • ĐỒ UỐNG MỖI NGÀY</text>
      <rect x="260" y="385" width="680" height="72" rx="36" fill="#d97706"/>
      <text x="600" y="432" text-anchor="middle" font-family="sans-serif" font-size="30" font-weight="700" fill="#ffffff">HOTLINE: 0912 345 678 • 125 LÊ LỢI</text>
      <text x="600" y="610" text-anchor="middle" font-family="sans-serif" font-size="24" fill="#94a3b8">QUY CÁCH: Nền Alu Vàng Kem • Chữ nổi Mica 3D • Kích thước 4.5m x 1.8m (BẢN V1)</text>
    </svg>
  `);

  const signV2Path = writeSampleSvg(uploadsDir, 'demo-banghieu-v2.svg', `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 720">
      <rect width="1200" height="720" fill="#0f172a"/>
      <rect x="60" y="90" width="1080" height="440" rx="24" fill="#ecfdf5" stroke="#10b981" stroke-width="10"/>
      <circle cx="215" cy="235" r="68" fill="#059669"/>
      <text x="215" y="250" text-anchor="middle" font-family="sans-serif" font-size="42" font-weight="800" fill="#ffffff">MÂY</text>
      <text x="670" y="245" text-anchor="middle" font-family="sans-serif" font-size="82" font-weight="900" fill="#065f46">TRÀ SỮA MÂY</text>
      <text x="670" y="320" text-anchor="middle" font-family="sans-serif" font-size="32" font-weight="600" fill="#047857">TRÀ SỮA THỦ CÔNG • NGUYÊN CHẤT</text>
      <rect x="220" y="385" width="760" height="76" rx="38" fill="#059669"/>
      <text x="600" y="434" text-anchor="middle" font-family="sans-serif" font-size="30" font-weight="700" fill="#ffffff">ĐẶT HÀNG: 0988 999 888 • 125 LÊ LỢI, Q.1</text>
      <text x="600" y="610" text-anchor="middle" font-family="sans-serif" font-size="24" fill="#cbd5e1">MẶT CHÍNH V2: Đổi nền xanh mint + Cập nhật SĐT mới + Thêm logo tròn (4.5m x 1.8m)</text>
    </svg>
  `);

  const signV2SidePath = writeSampleSvg(uploadsDir, 'demo-banghieu-v2-hong.svg', `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 720">
      <rect width="1000" height="720" fill="#0f172a"/>
      <rect x="260" y="80" width="480" height="520" rx="20" fill="#065f46" stroke="#34d399" stroke-width="8"/>
      <circle cx="500" cy="230" r="85" fill="#ffffff"/>
      <text x="500" y="246" text-anchor="middle" font-family="sans-serif" font-size="48" font-weight="900" fill="#065f46">MÂY</text>
      <text x="500" y="385" text-anchor="middle" font-family="sans-serif" font-size="44" font-weight="800" fill="#ffffff">TRÀ SỮA</text>
      <text x="500" y="445" text-anchor="middle" font-family="sans-serif" font-size="34" font-weight="700" fill="#a7f3d0">OPEN 08:00 - 22:00</text>
      <text x="500" y="665" text-anchor="middle" font-family="sans-serif" font-size="22" fill="#cbd5e1">HỘP ĐÈN VẪY 2 MẶT • ĐƯỜNG KÍNH 60x80cm • KHUNG SẮT SƠN TĨNH ĐIỆN</text>
    </svg>
  `);

  const labelV1Path = writeSampleSvg(uploadsDir, 'demo-tem-caphe-v1.svg', `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 700">
      <rect width="1000" height="700" fill="#faf5f0"/>
      <rect x="140" y="90" width="720" height="520" rx="28" fill="#451a03" stroke="#d97706" stroke-width="6"/>
      <rect x="170" y="120" width="660" height="460" rx="18" fill="none" stroke="#f59e0b" stroke-width="2" stroke-dasharray="10 6"/>
      <text x="500" y="235" text-anchor="middle" font-family="serif" font-size="64" font-weight="700" fill="#fef3c7">MỘC AN COFFEE</text>
      <text x="500" y="295" text-anchor="middle" font-family="sans-serif" font-size="26" letter-spacing="4" fill="#fbbf24">ROASTED ARABICA • CẦU ĐẤT</text>
      <line x1="300" y1="335" x2="700" y2="335" stroke="#b45309" stroke-width="2"/>
      <text x="500" y="405" text-anchor="middle" font-family="sans-serif" font-size="28" fill="#fde68a">Khối lượng tịnh: 500g • Rang mộc 100%</text>
      <text x="500" y="460" text-anchor="middle" font-family="sans-serif" font-size="22" fill="#fed7aa">NSX: In trên bao bì • HSD: 12 tháng</text>
      <rect x="360" y="505" width="280" height="44" rx="22" fill="#d97706"/>
      <text x="500" y="534" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="700" fill="#ffffff">IN DECAL NHỰA CÁN MỜ • 2.000 TEM</text>
    </svg>
  `);

  return { signV1Path, signV2Path, signV2SidePath, labelV1Path };
}

/**
 * Reset or initialize the shared Demo workspace (`ws_default`) in one clean transaction.
 */
export function resetDemoWorkspace(db, uploadsDir) {
  const { signV1Path, signV2Path, signV2SidePath, labelV1Path } = ensureDemoAssets(uploadsDir);
  const wsId = 'ws_default';
  const created = nowIso();

  db.exec('BEGIN IMMEDIATE;');
  try {
    const existingWs = db.prepare('SELECT id FROM workspaces WHERE id = ?').get(wsId);
    if (!existingWs) {
      db.prepare(`
        INSERT INTO workspaces (id, name, phone, tagline, owner_email, password_hash, plan, slug, bank_bin, bank_account, bank_owner, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'free', ?, ?, ?, ?, ?)
      `).run(
        wsId,
        'Xưởng In & Quảng Cáo Minh Tâm',
        '0909 123 456',
        'Thiết kế • In ấn bao bì • Bảng hiệu quảng cáo',
        'demo@chotmau.vn',
        hashPassword('demo1234'),
        'minh-tam',
        '970422',
        '0909123456',
        'XUONG IN MINH TAM',
        created
      );
    } else {
      db.prepare(`
        UPDATE workspaces
        SET name = ?, phone = ?, tagline = ?, bank_bin = ?, bank_account = ?, bank_owner = ?, plan = 'free', plan_expires_at = ''
        WHERE id = ?
      `).run(
        'Xưởng In & Quảng Cáo Minh Tâm',
        '0909 123 456',
        'Thiết kế • In ấn bao bì • Bảng hiệu quảng cáo',
        '970422',
        '0909123456',
        'XUONG IN MINH TAM',
        wsId
      );
    }

    // Collect custom uploaded files from ws_default before wipe
    const staleDemoFiles = db.prepare(`
      SELECT DISTINCT image_path FROM (
        SELECT v.image_path FROM versions v
        JOIN projects p ON p.id = v.project_id WHERE p.workspace_id = ?
        UNION
        SELECT vp.image_path FROM version_pages vp
        JOIN versions v ON v.id = vp.version_id
        JOIN projects p ON p.id = v.project_id WHERE p.workspace_id = ?
      )
    `).all(wsId, wsId).map((r) => r.image_path);

    // Reset demo members cleanly (restore active owner/staff and remove custom staff added by demo testers)
    db.prepare('DELETE FROM workspace_members WHERE workspace_id = ?').run(wsId);
    db.prepare(`
      INSERT INTO workspace_members (id, workspace_id, name, email, password_hash, role, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, 'owner', 1, ?)
    `).run('mem_demo_owner', wsId, 'Anh Tâm (Chủ xưởng)', 'demo@chotmau.vn', hashPassword('demo1234'), created);

    db.prepare(`
      INSERT INTO workspace_members (id, workspace_id, name, email, password_hash, role, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, 'staff', 1, ?)
    `).run('mem_demo_staff', wsId, 'Hùng (Thiết kế)', 'hung@chotmau.vn', hashPassword('hung1234'), created);

    // Clear all projects in ws_default and re-seed clean demo projects
    db.prepare('DELETE FROM projects WHERE workspace_id = ?').run(wsId);
    for (const p of staleDemoFiles) {
      const fname = path.posix.basename(p || '');
      if (fname && !fname.startsWith('demo-')) {
        const ref = db.prepare('SELECT 1 FROM versions WHERE image_path = ? UNION SELECT 1 FROM version_pages WHERE image_path = ? LIMIT 1').get(p, p);
        if (!ref) {
          fs.rmSync(path.join(uploadsDir, fname), { force: true });
        }
      }
    }

    const p1Id = 'prj_demo1';
    const p1V1Id = 'ver_demo1_v1';
    const p1V2Id = 'ver_demo1_v2';
    const p1V1Pg1 = 'pg_demo1_v1_1';
    const p1V2Pg1 = 'pg_demo1_v2_1';
    const p1V2Pg2 = 'pg_demo1_v2_2';

    db.prepare(`
      INSERT INTO projects (
        id, workspace_id, share_token, title, client_name, client_phone, category, status,
        deposit_amount, deposit_status, spec_size, spec_material, spec_quantity, spec_finishing, install_address,
        total_amount, due_date, watermark_enabled, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, 'pending', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      p1Id,
      wsId,
      'demo-tra-sua-may',
      'Bảng hiệu Alu chữ nổi Mica + Hộp đèn vẫy',
      'Chị Lan - Trà Sữa Mây',
      '0988 999 888',
      'Bảng hiệu',
      1500000,
      'Mặt chính 4.5m x 1.8m • Hộp đèn 60x80cm',
      'Nền Alu Alcorest 3mm + Chữ nổi Mica Đài Loan hắt sáng LED',
      '1 bảng chính + 1 hộp đèn 2 mặt',
      'Uốn chữ nổi chân fomex 5cm, đi nguồn chống nước ngoài trời',
      '125 Lê Lợi, P. Bến Thành, Q.1, TP.HCM',
      5200000,
      '2026-12-03',
      created,
      created
    );

    db.prepare('INSERT INTO versions (id, project_id, version_number, image_path, note, is_locked, created_at) VALUES (?, ?, 1, ?, ?, 1, ?)')
      .run(p1V1Id, p1Id, signV1Path, 'Bản thiết kế sơ bộ theo kích thước mặt tiền 4.5m', created);
    db.prepare('INSERT INTO version_pages (id, version_id, page_number, label, image_path) VALUES (?, ?, 1, ?, ?)')
      .run(p1V1Pg1, p1V1Id, 'Mặt chính', signV1Path);

    db.prepare('INSERT INTO versions (id, project_id, version_number, image_path, note, is_locked, created_at) VALUES (?, ?, 2, ?, ?, 0, ?)')
      .run(p1V2Id, p1Id, signV2Path, 'Đã đổi sang tông xanh mint, cập nhật SĐT và bổ sung bản vẽ hộp đèn vẫy 2 mặt', created);
    db.prepare('INSERT INTO version_pages (id, version_id, page_number, label, image_path) VALUES (?, ?, 1, ?, ?)')
      .run(p1V2Pg1, p1V2Id, 'Mặt chính 4.5m', signV2Path);
    db.prepare('INSERT INTO version_pages (id, version_id, page_number, label, image_path) VALUES (?, ?, 2, ?, ?)')
      .run(p1V2Pg2, p1V2Id, 'Hộp đèn vẫy', signV2SidePath);

    db.prepare(`
      INSERT INTO annotations (id, version_id, page_id, pin_number, x_percent, y_percent, author_name, author_role, content, status, created_at)
      VALUES (?, ?, ?, 1, 50, 58, 'Chị Lan (Khách)', 'client', 'Sửa lại số hotline thành 0988 999 888 và đổi nền sang màu xanh mint giúp chị.', 'resolved', ?)
    `).run(uid('ann_'), p1V1Id, p1V1Pg1, created);

    db.prepare(`
      INSERT INTO annotations (id, version_id, page_id, pin_number, x_percent, y_percent, author_name, author_role, content, status, created_at)
      VALUES (?, ?, ?, 1, 18, 33, 'Hùng (Thiết kế)', 'studio', 'Đã chèn logo tròn bên trái và nâng cỡ chữ chính lên 82pt. Mời chị kiểm tra cả tab Hộp đèn vẫy trước khi bấm Chốt duyệt để xưởng cho cắt CNC.', 'open', ?)
    `).run(uid('ann_'), p1V2Id, p1V2Pg1, created);

    db.prepare('INSERT INTO audit_logs (id, project_id, action, actor, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(uid('log_'), p1Id, 'version_uploaded', 'Hùng (Thiết kế)', 'Tải lên phiên bản V2 (2 mặt) sau khi sửa SĐT và màu nền', created);

    // Sample 2: Tem nhãn cà phê (Approved & Locked + VietQR Deposit)
    const p2Id = 'prj_demo2';
    const p2V1Id = 'ver_demo2_v1';
    const p2V1Pg1 = 'pg_demo2_v1_1';

    db.prepare(`
      INSERT INTO projects (
        id, workspace_id, share_token, title, client_name, client_phone, category, status, approved_version_id,
        deposit_amount, deposit_status, spec_size, spec_material, spec_quantity, spec_finishing, install_address,
        total_amount, due_date, watermark_enabled, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      p2Id,
      wsId,
      'demo-tem-caphe',
      'In 2.000 tem decal túi cà phê 500g',
      'Anh Hùng - Mộc An Coffee',
      '0903 456 789',
      'In ấn',
      p2V1Id,
      600000,
      '9cm x 13cm',
      'Decal nhựa sữa chống nước',
      '2.000 tem',
      'Cán màng mờ + Bế demi bo góc R4mm, cuộn 500 tem/cuộn',
      'Giao tận nơi: 44 Nguyễn Thị Minh Khai, Đà Lạt',
      1400000,
      '2026-11-30',
      created,
      created
    );

    db.prepare('INSERT INTO versions (id, project_id, version_number, image_path, note, is_locked, created_at) VALUES (?, ?, 1, ?, ?, 1, ?)')
      .run(p2V1Id, p2Id, labelV1Path, 'File in hệ CMYK chuẩn bế demi bo góc', created);
    db.prepare('INSERT INTO version_pages (id, version_id, page_number, label, image_path) VALUES (?, ?, 1, ?, ?)')
      .run(p2V1Pg1, p2V1Id, 'Tem chính 9x13cm', labelV1Path);

    db.prepare(`
      INSERT INTO approvals (id, project_id, version_id, approver_name, approver_phone, note, signature_data, verification_code, approved_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      uid('apr_'),
      p2Id,
      p2V1Id,
      'Nguyễn Mạnh Hùng',
      '0903 456 789',
      'Đã kiểm tra đúng chính tả và định lượng 500g, cho in luôn 2.000 tem.',
      '',
      'CM-8F2A91',
      created
    );

    db.prepare('INSERT INTO audit_logs (id, project_id, action, actor, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(uid('log_'), p2Id, 'approved', 'Nguyễn Mạnh Hùng', 'Chốt duyệt phiên bản V1 (Mã xác thực CM-8F2A91)', created);

    db.exec('COMMIT;');
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore
    }
    throw err;
  }
}

function seedDemoData(db, uploadsDir) {
  const existing = db.prepare('SELECT COUNT(*) AS count FROM workspaces').get();
  if (existing.count > 0) return;
  resetDemoWorkspace(db, uploadsDir);
}
