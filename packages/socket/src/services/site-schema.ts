import { DatabaseSync } from "node:sqlite"

const columnQuery = `
  SELECT name, type, "notnull" AS required, dflt_value AS defaultValue, pk, hidden
  FROM pragma_table_xinfo(?)
`
const indexQuery = `
  SELECT name, "unique" AS uniqueIndex, origin, partial FROM pragma_index_list(?)
`

/**
 * Check a serving generation's required schema without altering customer data.
 * New optional/defaulted columns may coexist with a previous generation.
 */
export function verifySharedSiteSchema(
  current: DatabaseSync,
  requiredSchema: string,
) {
  const expected = new DatabaseSync(":memory:")
  try {
    expected.exec(requiredSchema)
    const tables = expected
      .prepare(
        "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
      )
      .all()

    for (const table of tables) {
      const name = String(table.name)
      const columns = expected.prepare(columnQuery).all(name)
      const actualColumns = new Map(
        current
          .prepare(columnQuery)
          .all(name)
          .map((column) => [column.name, column]),
      )

      for (const column of columns) {
        const actual = actualColumns.get(column.name)
        if (!actual || JSON.stringify(actual) !== JSON.stringify(column)) {
          throw new Error(
            `Shared site schema is incompatible at ${name}.${column.name}`,
          )
        }
        actualColumns.delete(column.name)
      }

      for (const additional of actualColumns.values()) {
        if (
          additional.hidden === 0 &&
          additional.required === 1 &&
          additional.defaultValue === null
        ) {
          throw new Error(
            `Shared site schema requires an unknown column at ${name}.${additional.name}`,
          )
        }
      }

      const actualIndexes = new Map(
        current
          .prepare(indexQuery)
          .all(name)
          .map((index) => [index.name, index]),
      )
      for (const index of expected.prepare(indexQuery).all(name)) {
        if (
          JSON.stringify(actualIndexes.get(index.name)) !==
          JSON.stringify(index)
        ) {
          throw new Error(
            `Shared site schema is missing a compatible index at ${name}.${index.name}`,
          )
        }
      }
    }
  } finally {
    expected.close()
  }
}
