import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import pg from 'pg';

const schema = readFileSync(new URL('./001_initial.sql', import.meta.url), 'utf8');

export function openPostgres() {
  const Client = createRequire(import.meta.url)('pg-native');
  const client = new Client({ types: {
    getTypeParser(oid) {
      if (oid === 20 || oid === 1700) return Number;
      return pg.types.getTypeParser(oid);
    },
  } });
  client.connectSync(process.env.DATABASE_URL || '');
  try {
    client.querySync('BEGIN');
    client.querySync('SELECT pg_advisory_xact_lock(73184519)');
    if (!client.querySync("SELECT to_regclass('public.workspaces') AS existing")[0].existing) {
      client.querySync(schema);
    }
    client.querySync('COMMIT');
  } catch (error) {
    client.end();
    throw error;
  }
  return {
    engine: 'postgres',
    close() { client.end(); },
    exec(sql) {
      if (/^BEGIN IMMEDIATE;?$/i.test(sql.trim())) {
        client.querySync('BEGIN');
        client.querySync('SELECT pg_advisory_xact_lock(73184519)');
        return;
      }
      client.querySync(sql);
    },
    prepare(sql) {
      let index = 0;
      const statement = sql.replace(/\?/g, () => '$' + ++index);
      const query = args => client.querySync(statement, args.map(value => {
        if (value == null) return null;
        if (ArrayBuffer.isView(value)) return '\\x' + Buffer.from(value).toString('hex');
        return String(value);
      }));
      return {
        all(...args) { return query(args); },
        get(...args) { return query(args)[0]; },
        run(...args) { query(args); return { changes: Number(client.pq.cmdTuples()) }; },
      };
    },
  };
}
