// Field cleanup step 3 (owner, 2026-12): drop legacy columns that are empty on
// every row and no live code reads. Refuses to drop anything that has data.
//   students + leads: mkt_channel, mkt_attendance, mkt_type, mkt_contact_name,
//                     mkt_subagent, sl_heard_type, sl_channel, sl_referral_kind, sl_referral_who
//   leads only:       counseling_notes, case_officer_notes, management_notes
// (students' notes columns stay: the lead upload template is built from them.)
//
// Dry run by default (rolled back). Guard: refuses a non-local DB unless --allow-remote.
//   DEV : node src/migrations/dropEmptyLegacyColumns.js [--apply]
//   PROD: node src/migrations/dropEmptyLegacyColumns.js --allow-remote [--apply]
require('dotenv').config();
const { Pool } = require('pg');

const url  = process.env.DATABASE_URL || '';
const host = (url.split('@')[1] || '').split('/')[0] || '(unknown)';
const isLocal     = /localhost|127\.0\.0\.1|studylink_dev/.test(url);
const allowRemote = process.argv.includes('--allow-remote');
const APPLY       = process.argv.includes('--apply');

if (!url) { console.error('DATABASE_URL not set'); process.exit(1); }
if (!isLocal && !allowRemote) {
  console.error(`Refusing to run against non-local DB (${host}) without --allow-remote`);
  process.exit(1);
}

const pool = new Pool({ connectionString: url, ssl: isLocal ? false : { rejectUnauthorized: false } });

const SHARED = ['mkt_channel', 'mkt_attendance', 'mkt_type', 'mkt_contact_name', 'mkt_subagent',
                'sl_heard_type', 'sl_channel', 'sl_referral_kind', 'sl_referral_who'];
const DROP = { students: SHARED, leads: [...SHARED, 'counseling_notes', 'case_officer_notes', 'management_notes'] };

(async () => {
  console.log(`dropEmptyLegacyColumns -> ${host} ${APPLY ? '(APPLY)' : '(dry run)'}`);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const [table, cols] of Object.entries(DROP)) {
      const present = (await client.query(
        `SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name = ANY($2)`,
        [table, cols])).rows.map((r) => r.column_name);
      for (const col of present) {
        const n = (await client.query(`SELECT COUNT(*)::int n FROM ${table} WHERE NULLIF(btrim("${col}"::text), '') IS NOT NULL`)).rows[0].n;
        if (n) throw new Error(`${table}.${col} has ${n} non-empty rows; not dropping anything`);
      }
      if (present.length) await client.query(`ALTER TABLE ${table} ${present.map((c) => `DROP COLUMN "${c}"`).join(', ')}`);
      console.log(`${table}: dropped ${present.length} (${present.join(', ') || 'none left'})`);
    }
    await client.query(APPLY ? 'COMMIT' : 'ROLLBACK');
    console.log(APPLY ? 'Done.' : 'DRY RUN, rolled back (pass --apply to write)');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
    await pool.end();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
