import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

const MIGRATION_PATH = resolve(process.cwd(), 'migrations/0001_initial.sql');
const MIGRATION_SQL = readFileSync(MIGRATION_PATH, 'utf8');

class SqlitePreparedStatement {
  private readonly db: DatabaseSync;
  private readonly sql: string;
  private readonly params: SQLInputValue[];

  constructor(db: DatabaseSync, sql: string, params: SQLInputValue[] = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }

  bind(...values: unknown[]): SqlitePreparedStatement {
    return new SqlitePreparedStatement(this.db, this.sql, values as SQLInputValue[]);
  }

  async first<T = Record<string, unknown>>(): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const row = stmt.get(...this.params) as T | undefined;
    return row ?? null;
  }

  async all<T = Record<string, unknown>>(): Promise<{
    results: T[];
    success: true;
    meta: { changes: number };
  }> {
    const stmt = this.db.prepare(this.sql);
    const rows = stmt.all(...this.params) as T[];
    return { results: rows, success: true, meta: { changes: 0 } };
  }

  async run(): Promise<{ success: true; meta: { changes: number } }> {
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...this.params);
    return { success: true, meta: { changes: Number(info.changes) } };
  }

  executeSync(): { success: true; meta: { changes: number } } {
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...this.params);
    return { success: true, meta: { changes: Number(info.changes) } };
  }
}

export function createTestD1(): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec(MIGRATION_SQL);

  const db = {
    prepare(sql: string) {
      return new SqlitePreparedStatement(raw, sql);
    },
    async batch(statements: SqlitePreparedStatement[]) {
      raw.exec('BEGIN IMMEDIATE;');
      try {
        const results = statements.map((stmt) => stmt.executeSync());
        raw.exec('COMMIT;');
        return results;
      } catch (err) {
        raw.exec('ROLLBACK;');
        throw err;
      }
    },
  } as unknown as D1Database;

  return { db, raw };
}
