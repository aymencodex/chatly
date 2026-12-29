import type { Db } from './auth';

// Live state of a poll (question, options, per-option voters, current user's selections, closed flag).
export async function pollState(db: Db, pollId: string, meId: string) {
  const { rows } = await db.query(
    `SELECT p.id::text, p.message_seq::int AS seq, p.question, p.options, p.multi,
            p.closes_at AS "closesAt", p.created_at AS at, p.creator,
            u.username AS creator_name,
            COALESCE((SELECT json_agg(json_build_object('i', v.option_idx, 'uid', v.user_id, 'u', vu.username) ORDER BY v.created_at)
                      FROM poll_votes v JOIN users vu ON vu.id = v.user_id WHERE v.poll_id = p.id), '[]'::json) AS raw
     FROM polls p JOIN users u ON u.id = p.creator WHERE p.id::text = $1`, [String(pollId)]);
  const r = rows[0];
  if (!r) return null;
  const options: string[] = Array.isArray(r.options) ? r.options.map(String) : [];
  const raw: { i: number; uid: string; u: string }[] = Array.isArray(r.raw) ? r.raw : [];
  const mine: number[] = [];
  const voters: string[][] = options.map(() => []);
  for (const v of raw) {
    const idx = Number(v.i);
    if (idx >= 0 && idx < options.length) {
      voters[idx].push(v.u);
      if (v.uid === meId && !mine.includes(idx)) mine.push(idx);
    }
  }
  const closes = r.closesAt ? new Date(r.closesAt).getTime() : null;
  return {
    id: r.id as string,
    seq: r.seq as number,
    question: r.question as string,
    options,
    multi: !!r.multi,
    closesAt: r.closesAt,
    closed: closes !== null && closes <= Date.now(),
    at: r.at,
    creator: r.creator_name as string,
    mine,
    votes: options.map((_, i) => ({ i, count: voters[i].length, users: voters[i] })),
    total: raw.length,
  };
}

// Attaches `.poll` to every 'poll2' message row (leaves other rows untouched).
export async function attachPolls(db: Db, meId: string, rows: any[]) {
  const seqs = rows.filter((r) => r && r.kind === 'poll2' && Number.isInteger(r.seq)).map((r) => r.seq as number);
  if (!seqs.length) return rows;
  const ph = seqs.map((_, i) => '$' + (i + 1)).join(',');
  const { rows: polls } = await db.query(
    `SELECT id::text, message_seq::int AS seq FROM polls WHERE message_seq IN (${ph})`, seqs);
  const bySeq = new Map(polls.map((p) => [p.seq as number, p.id as string]));
  for (const row of rows) {
    if (row && row.kind === 'poll2') {
      const id = bySeq.get(row.seq);
      row.poll = id ? await pollState(db, id, meId) : null;
    }
  }
  return rows;
}
