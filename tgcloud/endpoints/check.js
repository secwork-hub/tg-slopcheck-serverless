import { db, EndpointError } from 'sdk';
import { sql } from 'sdk/db';
import { checksMeta } from '../schema.js';
import { analyzeText, cleanText, findMatches } from '../lib/slopcheck.js';

const MAX_LEN = 4000;

async function recordMeta(lang, score) {
  const day = new Date().toISOString().slice(0, 10);
  const dirty = score > 0 ? 1 : 0;
  await db.insert(checksMeta).values({
    day,
    lang,
    checksCount: 1,
    dirtyCount: dirty,
    totalScore: score,
  }).onConflictDoUpdate({
    target: [checksMeta.day, checksMeta.lang],
    set: {
      checksCount: sql`${checksMeta.checksCount} + 1`,
      dirtyCount: sql`${checksMeta.dirtyCount} + ${dirty}`,
      totalScore: sql`${checksMeta.totalScore} + ${score}`,
    },
  }).run();
}

export default async function (input, ctx) {
  const raw = typeof input?.text === 'string' ? input.text : '';
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new EndpointError('Text is required', { code: 'EMPTY_TEXT' });
  }
  const clipped = trimmed.length > MAX_LEN ? trimmed.slice(0, MAX_LEN) : trimmed;
  const result = analyzeText(clipped);
  const matches = findMatches(clipped);
  const { cleaned, removedInvisible, removedPaste } = cleanText(clipped);

  try {
    await recordMeta(result.lang, result.score);
  } catch (_err) {
    // Aggregate counter failure must not break editor check.
  }

  return {
    version: result.version,
    score: result.score,
    grade: result.grade,
    lang: result.lang,
    summary: result.summary,
    issues: result.issues,
    categories: result.categories,
    categoryCounts: result.categoryCounts,
    excerpts: result.excerpts,
    suggestions: result.suggestions,
    stats: result.stats,
    matches,
    cleaned,
    removedInvisible,
    removedPaste,
  };
}
