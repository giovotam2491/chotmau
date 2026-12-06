import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import pg from 'pg';

import path from 'node:path';
import { rootDir } from '../paths.js';

const schema = readFileSync(path.join(rootDir, 'src/postgres/001_initial.sql'), 'utf8');
const payosSchema = readFileSync(path.join(rootDir, 'src/postgres/002_payos_orders.sql'), 'utf8');
const uploadsSchema = readFileSync(path.join(rootDir, 'src/postgres/003_workspace_uploads.sql'), 'utf8');
type SqlValue = string | number | boolean | Uint8Array | null | undefined;
interface NativeClient {
  connectSync(url: string): void;
  end(): void;
  querySync<Row>(sql: string, params?: (string | null)[]): Row[];
  pq: { cmdTuples(): string };
}
export type Database = ReturnType<typeof openPostgres>;

export function openPostgres() {
  const Client = createRequire(import.meta.url)('pg-native');
  const client: NativeClient = new Client({ types: {
    getTypeParser(oid: number) {
      if (oid === 20 || oid === 1700) return Number;
      return pg.types.getTypeParser(oid as Parameters<typeof pg.types.getTypeParser>[0]);
    },
  } });
  client.connectSync(process.env.DATABASE_URL || '');
  try {
    client.querySync('BEGIN');
    client.querySync('SELECT pg_advisory_xact_lock(73184519)');
    if (!client.querySync<{ existing: string | null }>("SELECT to_regclass('public.workspaces') AS existing")[0].existing) {
      client.querySync(schema);
    }
    client.querySync(payosSchema);
    client.querySync(uploadsSchema);
    // Older releases stored the 48-character cookie itself. Convert those rows
    // under the startup lock so existing cookies survive the upgrade.
    client.querySync(`UPDATE sessions
      SET token = encode(sha256(convert_to(token, 'UTF8')), 'hex')
      WHERE token ~ '^[0-9a-f]{48}$'`);
    client.querySync('COMMIT');
  } catch (error) {
    client.end();
    throw error;
  }
  return {
    close() { client.end(); },
    beginWrite() {
      client.querySync('BEGIN');
      client.querySync('SELECT pg_advisory_xact_lock(73184519)');
    },
    exec(sql: string) {
      client.querySync(sql);
    },
    prepare<Row = Record<string, unknown>>(sql: string) {
      let index = 0;
      const statement = sql.replace(/\?/g, () => '$' + ++index);
      const query = (args: SqlValue[]) => client.querySync<Row>(statement, args.map(value => {
        if (value == null) return null;
        if (ArrayBuffer.isView(value)) return '\\x' + Buffer.from(value).toString('hex');
        return String(value);
      }));
      return {
        all(...args: SqlValue[]) { return query(args); },
        get(...args: SqlValue[]) { return query(args)[0] as Row | undefined; },
        run(...args: SqlValue[]) { query(args); return { changes: Number(client.pq.cmdTuples()) }; },
      };
    },
  };
}
