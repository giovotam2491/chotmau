import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import pg from 'pg';

import path from 'node:path';
import { rootDir } from '../paths.js';

const schema = readFileSync(path.join(rootDir, 'src/postgres/001_initial.sql'), 'utf8');
const payosSchema = readFileSync(path.join(rootDir, 'src/postgres/002_payos_orders.sql'), 'utf8');
const uploadsSchema = readFileSync(path.join(rootDir, 'src/postgres/003_workspace_uploads.sql'), 'utf8');
const indexesAndConstraintsSchema = readFileSync(path.join(rootDir, 'src/postgres/004_indexes_and_constraints.sql'), 'utf8');
const workspaceOtpSchema = readFileSync(path.join(rootDir, 'src/postgres/005_workspace_otp.sql'), 'utf8');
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
  const config = process.env.DATABASE_URL || '';
  const options = {
    connect_timeout: process.env.PGCONNECT_TIMEOUT || '3',
    keepalives: '1', keepalives_idle: '30', keepalives_interval: '10', keepalives_count: '3',
  };
  let connectionString: string;
  if (/^postgres(?:ql)?:\/\//i.test(config)) {
    const params = new URLSearchParams(config.split('?')[1]);
    const defaults = new URLSearchParams(Object.entries(options).filter(([key]) => !params.has(key)));
    connectionString = config + (config.includes('?') ? '&' : '?') + defaults.toString();
  } else {
    connectionString = Object.entries(options).map(([key, value]) => key + '=' + value).join(' ') + ' ' + config;
  }
  function connect(): NativeClient {
    const next: NativeClient = new Client({ types: {
      getTypeParser(oid: number) {
        if (oid === 20 || oid === 1700) return Number;
        return pg.types.getTypeParser(oid as Parameters<typeof pg.types.getTypeParser>[0]);
      },
    } });
    try {
      next.connectSync(connectionString);
      next.querySync("SET lock_timeout = '5s'; SET statement_timeout = '15s'");
      return next;
    } catch (error) {
      next.end();
      throw error;
    }
  }
  let client = connect();
  try {
    client.querySync('BEGIN');
    client.querySync('SELECT pg_advisory_xact_lock(73184519)');
    if (!client.querySync<{ existing: string | null }>("SELECT to_regclass('public.workspaces') AS existing")[0].existing) {
      client.querySync(schema);
    }
    client.querySync(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    const applied = new Set(
      client.querySync<{ version: string }>('SELECT version FROM schema_migrations').map((r) => r.version)
    );
    const applyMigration = (version: string, sql: string) => {
      if (applied.has(version)) return;
      client.querySync(sql);
      client.querySync('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING', [version]);
    };
    applyMigration('002_payos_orders', payosSchema);
    applyMigration('003_workspace_uploads', uploadsSchema);
    applyMigration('004_indexes_and_constraints', indexesAndConstraintsSchema);
    applyMigration('005_workspace_otp', workspaceOtpSchema);
    client.querySync(`UPDATE sessions
      SET token = encode(sha256(convert_to(token, 'UTF8')), 'hex')
      WHERE token ~ '^[0-9a-f]{48}$'`);
    client.querySync('COMMIT');
  } catch (error) {
    client.end();
    throw error;
  }
  let connected = true;
  let closed = false;
  let transaction = false;
  let interrupted: Error | undefined;

  function disconnect() {
    if (connected) client.end();
    connected = false;
  }

  function execute<Row>(sql: string, params?: (string | null)[]): Row[] {
    if (closed) throw new Error('Database closed');
    if (interrupted) throw interrupted;
    if (!connected) {
      client = connect();
      connected = true;
    }
    try {
      return client.querySync<Row>(sql, params);
    } catch (error) {
      if (error instanceof Error && (
        /no connection to the server|server closed the connection|terminating connection|connection (?:not open|is closed|reset)|broken pipe|could not (?:send|receive) data|SSL connection has been closed/i.test(error.message)
        || ('sqlState' in error && /^(08|57P0[123])/.test(String(error.sqlState)))
      )) {
        if (transaction) interrupted = error;
        disconnect();
      }
      throw error;
    }
  }
  return {
    close() { closed = true; disconnect(); },
    ping() {
      const hadConnection = connected;
      try { execute('SELECT 1'); }
      catch (error) {
        if (!hadConnection || connected || transaction || closed) throw error;
        execute('SELECT 1');
      }
    },
    beginWrite() {
      execute('BEGIN');
      transaction = true;
      try { execute('SELECT pg_advisory_xact_lock(73184519)'); }
      catch (error) {
        disconnect();
        transaction = false;
        interrupted = undefined;
        throw error;
      }
    },
    exec(sql: string) {
      if (/^ROLLBACK\s*;?$/i.test(sql.trim())) {
        try { if (connected) execute(sql); }
        finally { transaction = false; interrupted = undefined; }
        return;
      }
      execute(sql);
      if (/^COMMIT\s*;?$/i.test(sql.trim())) transaction = false;
    },
    prepare<Row = Record<string, unknown>>(sql: string) {
      let index = 0;
      const statement = sql.replace(/\?/g, () => '$' + ++index);
      const query = (args: SqlValue[]) => execute<Row>(statement, args.map(value => {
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
