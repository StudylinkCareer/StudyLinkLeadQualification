// Field cleanup step 2 (owner, 2026-12): one standard value per place.
//   Residency  -> the 34 provinces/cities after the 2025 merger (old provinces
//                 become the unit they joined, e.g. Binh Duong -> Ho Chi Minh City).
//   Destination -> the standard country codes from the 'country' lookup.
// The vietnam_province lookup is cut to the same 34 (others switched off, not
// deleted), so new sign-ups pick from it. Values it can't place stay untouched
// and are listed. Every changed value is copied to location_cleanup_backup first.
//
// Dry run by default (prints the mapping, writes nothing). Guard: refuses a
// non-local DB unless --allow-remote.
//   DEV : node src/migrations/standardizeResidencyDestination.js [--apply]
//   PROD: node src/migrations/standardizeResidencyDestination.js --allow-remote [--apply]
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
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// The 34 units: code -> Vietnamese label. Codes reuse the existing lookup codes.
const UNITS = {
  'An Giang': 'An Giang', 'Bac Ninh': 'Bắc Ninh', 'Ca Mau': 'Cà Mau', 'Can Tho': 'Cần Thơ', 'Cao Bang': 'Cao Bằng',
  'Da Nang': 'Đà Nẵng', 'Dak Lak': 'Đắk Lắk', 'Dien Bien': 'Điện Biên', 'Dong Nai': 'Đồng Nai', 'Dong Thap': 'Đồng Tháp',
  'Gia Lai': 'Gia Lai', 'Ha Noi': 'Hà Nội', 'Ha Tinh': 'Hà Tĩnh', 'Hai Phong': 'Hải Phòng', 'Ho Chi Minh City': 'Hồ Chí Minh',
  'Hue': 'Huế', 'Hung Yen': 'Hưng Yên', 'Khanh Hoa': 'Khánh Hòa', 'Lai Chau': 'Lai Châu', 'Lam Dong': 'Lâm Đồng',
  'Lang Son': 'Lạng Sơn', 'Lao Cai': 'Lào Cai', 'Nghe An': 'Nghệ An', 'Ninh Binh': 'Ninh Bình', 'Phu Tho': 'Phú Thọ',
  'Quang Ngai': 'Quảng Ngãi', 'Quang Ninh': 'Quảng Ninh', 'Quang Tri': 'Quảng Trị', 'Son La': 'Sơn La', 'Tay Ninh': 'Tây Ninh',
  'Thai Nguyen': 'Thái Nguyên', 'Thanh Hoa': 'Thanh Hóa', 'Tuyen Quang': 'Tuyên Quang', 'Vinh Long': 'Vĩnh Long',
};
// Other spellings and the pre-merger provinces -> unit code.
const ALIASES = {
  'Ho Chi Minh': 'Ho Chi Minh City', 'HCM': 'Ho Chi Minh City', 'HCMC': 'Ho Chi Minh City', 'Saigon': 'Ho Chi Minh City',
  'Sai Gon': 'Ho Chi Minh City', 'Binh Duong': 'Ho Chi Minh City', 'Ba Ria Vung Tau': 'Ho Chi Minh City', 'Vung Tau': 'Ho Chi Minh City',
  'Hanoi': 'Ha Noi', 'Thua Thien Hue': 'Hue', 'Hai Duong': 'Hai Phong', 'Quang Nam': 'Da Nang', 'Soc Trang': 'Can Tho',
  'Hau Giang': 'Can Tho', 'Vinh': 'Nghe An', 'Quang Binh': 'Quang Tri', 'Binh Phuoc': 'Dong Nai', 'Kon Tum': 'Quang Ngai',
  'Phu Yen': 'Dak Lak', 'Dak Nong': 'Lam Dong', 'Binh Thuan': 'Lam Dong', 'Ha Nam': 'Ninh Binh', 'Nam Dinh': 'Ninh Binh',
  'Bac Giang': 'Bac Ninh', 'Bac Kan': 'Thai Nguyen', 'Vinh Phuc': 'Phu Tho', 'Hoa Binh': 'Phu Tho', 'Ha Giang': 'Tuyen Quang',
  'Yen Bai': 'Lao Cai', 'Thai Binh': 'Hung Yen', 'Ninh Thuan': 'Khanh Hoa', 'Binh Dinh': 'Gia Lai', 'Long An': 'Tay Ninh',
  'Tien Giang': 'Dong Thap', 'Kien Giang': 'An Giang', 'Ben Tre': 'Vinh Long', 'Tra Vinh': 'Vinh Long', 'Bac Lieu': 'Ca Mau',
};
const PROVINCE = new Map([...Object.keys(UNITS).map((c) => [fold(c), c]), ...Object.entries(ALIASES).map(([a, c]) => [fold(a), c])]);
const province = (v) => PROVINCE.get(fold(v).replace(/^(thanh pho|tp|tinh) /, '').replace(/ (city|province)$/, '')) || null;

// Destination tokens -> country code (codes come from the lookup; these add other spellings).
const COUNTRY_ALIASES = {
  'Uc': 'Australia', 'My': 'United States', 'USA': 'United States', 'US': 'United States', 'Hoa Ky': 'United States',
  'UK': 'United Kingdom', 'Anh': 'United Kingdom', 'Anh Quoc': 'United Kingdom', 'Korea': 'South Korea', 'Han Quoc': 'South Korea',
  'Holland': 'Netherlands', 'Ha Lan': 'Netherlands', 'Duc': 'Germany', 'Phap': 'France', 'Thuy Dien': 'Sweden', 'Thuy Si': 'Switzerland',
  'Nhat': 'Japan', 'Nhat Ban': 'Japan', 'Trung Quoc': 'China', 'Dai Loan': 'Taiwan', 'Viet Nam': 'Vietnam', 'Czech': 'Czech Republic',
};
const SPLIT = /,|;|\/| - | or | hoặc | hoac | và | va | and /i;

(async () => {
  console.log(`standardizeResidencyDestination -> ${host} ${APPLY ? '(APPLY)' : '(dry run)'}`);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const countries = (await client.query(`SELECT code, label_vi FROM lookup_values WHERE category='country'`)).rows;
    const COUNTRY = new Map();
    for (const c of countries) { COUNTRY.set(fold(c.code), c.code); if (c.label_vi) COUNTRY.set(fold(c.label_vi), c.code); }
    for (const [a, c] of Object.entries(COUNTRY_ALIASES)) COUNTRY.set(fold(a), c);
    const destination = (v) => {
      const parts = String(v).split(SPLIT).map((s) => s.trim()).filter(Boolean);
      const codes = parts.map((p) => COUNTRY.get(fold(p)));
      if (!codes.length || codes.some((c) => !c)) return null;   // anything vague: leave the whole value alone
      return [...new Set(codes)].join(', ');
    };

    await client.query(`CREATE TABLE IF NOT EXISTS location_cleanup_backup (
      id serial PRIMARY KEY, table_name text, row_key text, column_name text, old_value text, new_value text, changed_at timestamptz DEFAULT now())`);

    const plan = [
      ['students', 'student_id', 'residency', province],
      ['students', 'student_id', 'destination_country', destination],
      ['leads', 'lead_id', 'destination_country', destination],
    ];
    for (const [table, key, col, fn] of plan) {
      const vals = (await client.query(`SELECT "${col}" AS v, COUNT(*)::int n FROM ${table} WHERE NULLIF(btrim("${col}"), '') IS NOT NULL GROUP BY 1`)).rows;
      const changes = [], unmapped = [];
      let rows = 0;
      for (const { v, n } of vals) {
        const to = fn(v);
        if (!to) unmapped.push(`${v} (${n})`);
        else if (to !== v) { changes.push([v, to, n]); rows += n; }
      }
      console.log(`\n== ${table}.${col}: ${vals.length} distinct values, ${changes.length} renamed (${rows} rows), ${unmapped.length} left as is`);
      for (const [v, to, n] of changes.sort((a, b) => b[2] - a[2])) console.log(`   ${v}  ->  ${to}   (${n})`);
      if (unmapped.length) console.log('   left as is:', unmapped.join(' | '));
      for (const [v, to] of changes) {
        await client.query(
          `INSERT INTO location_cleanup_backup (table_name, row_key, column_name, old_value, new_value)
           SELECT $1, ${key}::text, $2, "${col}", $4 FROM ${table} WHERE "${col}" = $3`, [table, col, v, to]);
        await client.query(`UPDATE ${table} SET "${col}" = $2 WHERE "${col}" = $1`, [v, to]);
      }
    }

    // Province list: the 34 units on, every other province off.
    for (const [code, vi] of Object.entries(UNITS)) {
      const r = await client.query(
        `UPDATE lookup_values SET is_active = true, label_vi = $2
          WHERE category = 'vietnam_province' AND (code = $1 OR ($1 = 'Hue' AND code = 'Thua Thien-Hue'))
          RETURNING id`, [code, vi]);
      if (code === 'Hue') await client.query(`UPDATE lookup_values SET code = 'Hue' WHERE category = 'vietnam_province' AND code = 'Thua Thien-Hue'`);
      if (!r.rowCount) throw new Error(`province lookup row missing for ${code}`);
    }
    const off = await client.query(
      `UPDATE lookup_values SET is_active = false WHERE category = 'vietnam_province' AND code <> ALL($1) AND is_active RETURNING code`,
      [Object.keys(UNITS)]);
    console.log(`\n== province list: 34 kept, ${off.rowCount} switched off`);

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
