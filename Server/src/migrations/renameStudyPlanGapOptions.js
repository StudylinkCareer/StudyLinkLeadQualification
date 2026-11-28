// Study plan & gap options reworded to the owner's 2026 scoring sheet (2026-11).
// Renames each stored answer to the new wording of the SAME tier, so scores
// don't change, and updates the study_plan_gap lookup list to match.
// The scorer accepts both wordings, so this can run before or after deploy.
//
// Idempotent. Guard: refuses a non-local DB unless --allow-remote.
//   DEV : node src/migrations/renameStudyPlanGapOptions.js
//   PROD: node src/migrations/renameStudyPlanGapOptions.js --allow-remote
require('dotenv').config();
const { Pool } = require('pg');

const url  = process.env.DATABASE_URL || '';
const host = (url.split('@')[1] || '').split('/')[0] || '(unknown)';
const isLocal     = /localhost|127\.0\.0\.1|studylink_dev/.test(url);
const allowRemote = process.argv.includes('--allow-remote');

if (!url) { console.error('DATABASE_URL not set'); process.exit(1); }
if (!isLocal && !allowRemote) {
  console.error(`Refusing to run against non-local DB (${host}) without --allow-remote`);
  process.exit(1);
}

const pool = new Pool({ connectionString: url, ssl: isLocal ? false : { rejectUnauthorized: false } });

// [old stored value, new stored value, Vietnamese label], tier 1 → 5.
const RENAMES = [
  ['Different major, 5+ year gap', 'Unrelated major, gap over 1 year',
   'Ngành không liên quan đến lý lịch bản thân hoặc gia đình, thời gian trống hơn 1 năm'],
  ['Different major, 2-5 year gap', 'Unrelated major, gap under 1 year',
   'Ngành không liên quan đến lý lịch bản thân hoặc gia đình, thời gian trống dưới 1 năm'],
  ['Same major, 2-5 year gap', 'Unrelated major, no gap',
   'Ngành không liên quan đến lý lịch bản thân hoặc gia đình, không có thời gian trống'],
  ['Same major, < 2 year gap', 'Related major, up to 1 year gap (explained)',
   'Ngành có liên quan đến lý lịch bản thân hoặc gia đình, thời gian trống tối đa 1 năm kèm giải trình hợp lý'],
  ['Same major, no gap', 'Related major, no gap',
   'Ngành có liên quan đến lý lịch bản thân hoặc gia đình, không có thời gian trống'],
];

(async () => {
  console.log(`renameStudyPlanGapOptions -> ${host}`);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const hasStaging = (await client.query(`SELECT to_regclass('public.students_staging') IS NOT NULL AS ok`)).rows[0].ok;
    for (const [oldV, newV, vi] of RENAMES) {
      const s = await client.query(`UPDATE students SET study_plan_gap = $2 WHERE study_plan_gap = $1`, [oldV, newV]);
      const st = hasStaging ? await client.query(`UPDATE students_staging SET study_plan_gap = $2 WHERE study_plan_gap = $1`, [oldV, newV]) : { rowCount: 0 };
      const l = await client.query(
        `UPDATE lookup_values SET code = $2, label_en = $2, label_vi = $3
          WHERE category = 'study_plan_gap' AND (code = $1 OR code = $2)`, [oldV, newV, vi]);
      console.log(`${oldV}  ->  ${newV}: students ${s.rowCount}, staging ${st.rowCount}, lookup ${l.rowCount}`);
    }
    await client.query('COMMIT');
    console.log('Done.');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
    await pool.end();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
