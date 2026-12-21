import { CompiledQuery, Kysely, SqliteDialect, type Driver } from 'kysely'
import type SQLite from 'better-sqlite3'
import type { Database } from '../schema.js'

class ImmediateDialect extends SqliteDialect {
  constructor(private readonly nativeDatabase: SQLite.Database) {
    super({ database: nativeDatabase })
  }

  override createDriver(): Driver {
    const backend = super.createDriver()
    backend.beginTransaction = async (connection) => {
      await connection.executeQuery(CompiledQuery.raw('BEGIN IMMEDIATE'))
    }
    const rollback = backend.rollbackTransaction.bind(backend)
    backend.rollbackTransaction = async (connection) => {
      // SQLite 可能已自动回滚。再次执行 ROLLBACK 会覆盖最初的异常。
      if (this.nativeDatabase.inTransaction) await rollback(connection)
    }
    return backend
  }
}

/** 原生 SQLite 句柄交给 Kysely。驱动未初始化时由 closeUnused 补齐关闭。 */
export function createSqliteKysely(database: SQLite.Database) {
  return {
    db: new Kysely<Database>({ dialect: new ImmediateDialect(database) }),
    closeUnused() {
      if (database.open) database.close()
    },
  }
}
