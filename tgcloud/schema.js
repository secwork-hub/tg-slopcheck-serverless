import { table, integer, text, primaryKey } from 'sdk/db';

export const checksMeta = table('checks_meta', {
  day:         text('day').notNull(),
  lang:        text('lang').notNull(),
  checksCount: integer('checks_count').notNull().default(0),
  dirtyCount:  integer('dirty_count').notNull().default(0),
  totalScore:  integer('total_score').notNull().default(0),
}, (t) => ({
  pk: primaryKey({ columns: [t.day, t.lang] }),
}));
