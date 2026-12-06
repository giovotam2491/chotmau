import { openPostgres, type Database } from './postgres/database.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { hashPassword } from './auth.js';
import { ensureDemoAssets } from './demo-assets.js';

export function createDatabase(dataDir: string) {
  const uploadsDir = path.join(dataDir, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const db = openPostgres();
  try {
    seedDemoData(db, uploadsDir);
    return { db, uploadsDir };
  } catch (error) {
    db.close();
    throw error;
  }
}

function nowIso() {
  return new Date().toISOString();
}

function uid(prefix = '') {
  return `${prefix}${crypto.randomBytes(6).toString('hex')}`;
}

const flower = {
  title: 'Bảng hiệu Tiệm hoa Mộc Miên',
  client: 'Chị Lan – Tiệm hoa Mộc Miên',
  size: 'Mặt chính 4,5 × 1,8 m • Biển vẫy tròn Ø60 cm',
  quantity: '1 bảng chính + 1 biển vẫy tròn hai mặt',
  firstNote: 'Phương án đầu cho mặt tiền tiệm hoa rộng 4,5 m.',
  secondNote: 'Đã tăng cỡ tên Mộc Miên và bổ sung biển vẫy tròn có biểu tượng hoa đỏ.',
  mainLabel: 'Mặt chính 4,5 m',
  sideLabel: 'Biển vẫy tròn',
  log: 'Tải lên Bản 2 gồm mặt bảng chính đã phóng lớn tên tiệm và biển vẫy tròn.',
  firstPin: 'Tên Mộc Miên hơi nhỏ khi nhìn từ bên kia đường. Nhờ xưởng phóng lớn tên tiệm giúp chị.',
  secondPin: 'Đã tăng cỡ tên tiệm. Mời chị xem biểu tượng hoa đỏ trên biển vẫy tròn trước khi ký duyệt.',
};

const tea = {
  title: 'Tem hộp Trà sen Hồ Tây · 100 g',
  client: 'Anh Hùng – Trà sen Hồ Tây',
  delivery: 'Giao tại cơ sở đóng trà, Quảng An, Tây Hồ, Hà Nội',
  note: 'Tem hộp 100 g nền xanh sen, minh họa hoa sen nét mảnh. Cán mờ và bế demi bo góc.',
  label: 'Tem hộp 100 g',
  approval: 'Đã kiểm tra tên Trà sen Hồ Tây và khối lượng tịnh 100 g. Duyệt in 2.000 tem.',
};

/**
 * Reset or initialize the shared Demo workspace (`ws_default`) in one clean transaction.
 */
export function resetDemoWorkspace(db: Database, uploadsDir: string) {
  const { signV1Path, signV2Path, signV2SidePath, labelV1Path } = ensureDemoAssets(uploadsDir);
  const wsId = 'ws_default';
  const created = nowIso();

  db.beginWrite();
  try {
    const existingWs = db.prepare<{ id: string }>('SELECT id FROM workspaces WHERE id = ?').get(wsId);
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
    const staleDemoFiles = db.prepare<{ image_path: string }>(`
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
      flower.title,
      flower.client,
      '0988 999 888',
      'Bảng hiệu',
      1500000,
      flower.size,
      'Nền Alu Alcorest 3mm + Chữ nổi Mica Đài Loan hắt sáng LED',
      flower.quantity,
      'Uốn chữ nổi chân fomex 5cm, đi nguồn chống nước ngoài trời',
      '125 Lê Lợi, P. Bến Thành, Q.1, TP.HCM',
      5200000,
      '2026-12-03',
      created,
      created
    );

    db.prepare('INSERT INTO versions (id, project_id, version_number, image_path, note, is_locked, created_at) VALUES (?, ?, 1, ?, ?, 1, ?)')
      .run(p1V1Id, p1Id, signV1Path, flower.firstNote, created);
    db.prepare('INSERT INTO version_pages (id, version_id, page_number, label, image_path) VALUES (?, ?, 1, ?, ?)')
      .run(p1V1Pg1, p1V1Id, 'Mặt chính', signV1Path);

    db.prepare('INSERT INTO versions (id, project_id, version_number, image_path, note, is_locked, created_at) VALUES (?, ?, 2, ?, ?, 0, ?)')
      .run(p1V2Id, p1Id, signV2Path, flower.secondNote, created);
    db.prepare('INSERT INTO version_pages (id, version_id, page_number, label, image_path) VALUES (?, ?, 1, ?, ?)')
      .run(p1V2Pg1, p1V2Id, flower.mainLabel, signV2Path);
    db.prepare('INSERT INTO version_pages (id, version_id, page_number, label, image_path) VALUES (?, ?, 2, ?, ?)')
      .run(p1V2Pg2, p1V2Id, flower.sideLabel, signV2SidePath);

    db.prepare(`
      INSERT INTO annotations (id, version_id, page_id, pin_number, x_percent, y_percent, author_name, author_role, content, status, created_at)
      VALUES (?, ?, ?, 1, 50, 58, 'Chị Lan (Khách)', 'client', ?, 'resolved', ?)
    `).run(uid('ann_'), p1V1Id, p1V1Pg1, flower.firstPin, created);

    db.prepare(`
      INSERT INTO annotations (id, version_id, page_id, pin_number, x_percent, y_percent, author_name, author_role, content, status, created_at)
      VALUES (?, ?, ?, 1, 18, 33, 'Hùng (Thiết kế)', 'studio', ?, 'open', ?)
    `).run(uid('ann_'), p1V2Id, p1V2Pg1, flower.secondPin, created);

    db.prepare('INSERT INTO audit_logs (id, project_id, action, actor, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(uid('log_'), p1Id, 'version_uploaded', 'Hùng (Thiết kế)', flower.log, created);

    // Approved tea label with a pending deposit.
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
      tea.title,
      tea.client,
      '0903 456 789',
      'In ấn',
      p2V1Id,
      600000,
      '9cm x 13cm',
      'Decal nhựa sữa chống nước',
      '2.000 tem',
      'Cán màng mờ + Bế demi bo góc R4mm, cuộn 500 tem/cuộn',
      tea.delivery,
      1400000,
      '2026-11-30',
      created,
      created
    );

    db.prepare('INSERT INTO versions (id, project_id, version_number, image_path, note, is_locked, created_at) VALUES (?, ?, 1, ?, ?, 1, ?)')
      .run(p2V1Id, p2Id, labelV1Path, tea.note, created);
    db.prepare('INSERT INTO version_pages (id, version_id, page_number, label, image_path) VALUES (?, ?, 1, ?, ?)')
      .run(p2V1Pg1, p2V1Id, tea.label, labelV1Path);

    db.prepare(`
      INSERT INTO approvals (id, project_id, version_id, approver_name, approver_phone, note, signature_data, verification_code, approved_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      uid('apr_'),
      p2Id,
      p2V1Id,
      'Nguyễn Mạnh Hùng',
      '0903 456 789',
      tea.approval,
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

function seedDemoData(db: Database, uploadsDir: string) {
  const existing = db.prepare<{ count: number }>('SELECT COUNT(*) AS count FROM workspaces').get();
  if (existing && existing.count > 0) return;
  resetDemoWorkspace(db, uploadsDir);
}
