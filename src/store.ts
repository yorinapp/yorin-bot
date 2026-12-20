/** Small persistent state in SQLite (Node's built-in driver): custom tags and bot memory. */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.ts';

mkdirSync(config.dataDir, { recursive: true });
const db = new DatabaseSync(join(config.dataDir, 'yorin-bot.db'));
db.exec(`
  create table if not exists tags (
    name text primary key,
    content text not null,
    author text not null,
    uses integer not null default 0,
    updated_at integer not null
  );
  create table if not exists kv (key text primary key, value text not null);
`);

export type Tag = { name: string; content: string; author: string; uses: number; updated_at: number };

export const tags = {
  get: (name: string) => db.prepare('select * from tags where name = ?').get(name) as Tag | undefined,
  list: () => db.prepare('select * from tags order by uses desc, name').all() as Tag[],
  search: (q: string) =>
    db.prepare('select name from tags where name like ? order by uses desc limit 25').all(`%${q}%`) as { name: string }[],
  put: (name: string, content: string, author: string) =>
    db
      .prepare(
        `insert into tags (name, content, author, updated_at) values (?, ?, ?, ?)
         on conflict(name) do update set content = excluded.content, author = excluded.author, updated_at = excluded.updated_at`,
      )
      .run(name, content, author, Date.now()),
  remove: (name: string) => db.prepare('delete from tags where name = ?').run(name).changes > 0,
  used: (name: string) => db.prepare('update tags set uses = uses + 1 where name = ?').run(name),
};

export const kv = {
  get: (key: string) => (db.prepare('select value from kv where key = ?').get(key) as { value: string } | undefined)?.value,
  set: (key: string, value: string) =>
    db.prepare('insert into kv (key, value) values (?, ?) on conflict(key) do update set value = excluded.value').run(key, value),
  /** Every key starting with `prefix` (giveaways, polls). */
  entries: (prefix: string) =>
    db.prepare("select key, value from kv where key like ? escape '\\' order by key").all(`${prefix.replace(/[\\%_]/g, '\\$&')}%`) as { key: string; value: string }[],
};

/** JSON records in the kv table under "<kind>:<id>", with ids from a per-kind counter. */
export function records<T extends { id: number }>(kind: string) {
  const key = (id: number) => `${kind}:${id}`;
  return {
    get: (id: number) => {
      const raw = kv.get(key(id));
      return raw ? (JSON.parse(raw) as T) : undefined;
    },
    put: (record: T) => kv.set(key(record.id), JSON.stringify(record)),
    all: () =>
      kv
        .entries(`${kind}:`)
        .filter((e) => /^\d+$/.test(e.key.slice(kind.length + 1)))
        .map((e) => JSON.parse(e.value) as T)
        .sort((a, b) => a.id - b.id),
    nextId: () => {
      const id = Number(kv.get(`seq:${kind}`) ?? '0') + 1;
      kv.set(`seq:${kind}`, String(id));
      return id;
    },
  };
}

/** Files the bot keeps next to its database (giveaway images), under DATA_DIR/media. */
export const mediaDir = join(config.dataDir, 'media');
mkdirSync(mediaDir, { recursive: true });
