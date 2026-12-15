// Minimal in-memory stand-in for the Supabase query builder used in unit tests.
// Records every call so tests can assert on them; `upsert` honours onConflict
// the way a unique constraint would, so a repeated key keeps one row.
// `lookups` answer .single()/.maybeSingle(); `lists` answer an awaited query.

export interface FakeCall {
  table: string;
  method: string;
  args: unknown[];
}

type Row = Record<string, unknown>;

export function createFakeSupabase(lookups: Record<string, Row | null> = {}, lists: Record<string, Row[]> = {}) {
  const calls: FakeCall[] = [];
  const tables: Record<string, Map<string, Row>> = {};
  let autoId = 0;

  function table(name: string): Map<string, Row> {
    return (tables[name] ??= new Map());
  }

  function builder(name: string) {
    const record = (method: string, args: unknown[]) => calls.push({ table: name, method, args });
    const done = { data: lists[name] ?? null, error: null };
    const b: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'neq', 'order', 'limit', 'update']) {
      b[method] = (...args: unknown[]) => {
        record(method, args);
        return b;
      };
    }
    b.insert = (row: Row) => {
      record('insert', [row]);
      table(name).set(`auto-${++autoId}`, row);
      return b;
    };
    b.upsert = (row: Row, opts?: { onConflict?: string }) => {
      record('upsert', [row, opts]);
      const key = opts?.onConflict ? String(row[opts.onConflict]) : `auto-${++autoId}`;
      table(name).set(key, { ...table(name).get(key), ...row });
      return b;
    };
    b.maybeSingle = () => {
      record('maybeSingle', []);
      return Promise.resolve({ data: lookups[name] ?? null, error: null });
    };
    b.single = b.maybeSingle;
    // Awaiting the builder itself (insert/update/upsert without .single()).
    b.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
      Promise.resolve(done).then(resolve, reject);
    return b;
  }

  const client = {
    from(name: string) {
      calls.push({ table: name, method: 'from', args: [] });
      return builder(name);
    }
  };

  return { client, calls, tables };
}
