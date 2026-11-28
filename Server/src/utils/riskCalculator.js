// Weighted scoring engine for risk assessment
// 14 scored fields × weights, total max weight = 40, max score = 200
// Source of truth: the owner's "Lead Scoring 2026. FINAL" sheet (2026-11).

const SCORING_FIELDS = {
  // Student Info fields that contribute to score
  'leadSource':      { weight: 2, field: 'Lead Source' },
  'interaction':     { weight: 1, field: 'Interaction' },
  'destinationCountry': { weight: 2, field: 'Destination Country' },
  'timeline':        { weight: 3, field: 'Timeline' },
  'residency':       { weight: 3, field: 'Residency' },
  // Self Assessment fields
  'budget':          { weight: 4, field: 'Budget' },
  'scholarshipDemand': { weight: 3, field: 'Scholarship Demand' },
  'englishLevel':    { weight: 4, field: 'English Level' },
  'gpa':             { weight: 2, field: 'GPA' },
  'immigrationHistory': { weight: 3, field: 'Immigration History' },
  'sponsorIncome':   { weight: 4, field: 'Sponsor Income' },
  'incomeEvidence':  { weight: 4, field: 'Income Evidence' },
  'studyPlanGap':    { weight: 3, field: 'Study Plan & Gap Years' },
  'ultimateObjective': { weight: 2, field: 'Ultimate Objective' },
};

// Tier options for scored Student Info fields — tier value is 1-5 based on position
const FIELD_TIERS = {
  leadSource: null, // scored from LEAD_SOURCE_TIERS below
  interaction: ['Only left contact', 'Fill lead form partly', 'Fill lead form fully', 'Queries', 'Call in-Walk in'],
  destinationCountry: null, // scored from COUNTRY_TIERS below
  timeline: ['36+ months', '24-36 months', '12-24 months', '6-12 months', 'Next 6 months'],
  residency: null, // scored from PROVINCE_TIERS below
  budget: ['< 300M VND', '300-500M VND', '500-800M VND', '800M-1B VND', '1-1.5B VND'],
  scholarshipDemand: ['100% scholarship', '60-90% scholarship', '30-50% scholarship', '20-25% scholarship', 'No scholarship needed'],
  englishLevel: ['Beginner', 'IELTS 4-4.5', 'IELTS 5-5.5', 'IELTS 6-6.5', 'IELTS 7+'],
  gpa: ['< 6.5', '6.5-6.9', '7-7.9', '8-8.9', '9+'],
  immigrationHistory: ['Visa rejection (self)', 'Rejection/overstay (family)', 'No travel history', 'Travelled in Asia', 'Travelled to Western countries'],
  sponsorIncome: ['< 300M VND', '300-500M VND', '500-800M VND', '800M-1B VND', '1-1.5B VND'],
  incomeEvidence: ['0% documented', '30-35% documented', '50% documented', '70-75% documented', '100% documented'],
  studyPlanGap: ['Unrelated major, gap over 1 year', 'Unrelated major, gap under 1 year', 'Unrelated major, no gap',
                 'Related major, up to 1 year gap (explained)', 'Related major, no gap'],
  ultimateObjective: ['Migration only', 'Work only', 'Study but work more', 'Study for migration pathway', 'Study only'],
};

// Study plan answers saved before the 2026-11 rewording, by tier, so they
// still score until the data migration renames them.
const LEGACY_TIERS = {
  studyPlanGap: {
    'Different major, 5+ year gap': 1, 'Different major, 2-5 year gap': 2, 'Same major, 2-5 year gap': 3,
    'Same major, < 2 year gap': 4, 'Same major, no gap': 5,
  },
};

// Lead Source tiers. Old pre-restructure values stay so records not yet
// updated still score; the retired 'Event/Campaign' counts as an event.
const LEAD_SOURCE_TIERS = {
  'Databases': 1,
  'On-line': 2,
  'Third party event': 3,
  'B2B referrals': 4,
  'Personal referrals': 5,
  'FB-Zalo-GG-TikTok ads': 2,
  'School outreach': 3,
  'Subagent referrals': 4,
  'Ex-client': 5,
  'Event/Campaign': 3,
};

// Lowercase, no Vietnamese accents, punctuation as spaces.
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Destination: the tier of the country; several countries take the highest.
const COUNTRY_TIERS = {
  1: ['Vietnam', 'Viet Nam'],
  2: ['Malaysia', 'Philippines', 'Singapore', 'Thailand', 'China', 'Taiwan', 'India', 'Trung Quoc', 'Dai Loan', 'An Do'],
  3: ['South Korea', 'Korea', 'Han Quoc', 'Japan', 'Nhat', 'Nhat Ban', 'France', 'Phap', 'Germany', 'Duc', 'Netherlands', 'Holland', 'Ha Lan',
      'Hungary', 'Poland', 'Austria', 'Switzerland', 'Finland', 'Denmark', 'Sweden', 'Thuy Dien', 'Norway', 'Czech Republic',
      'Belgium', 'Italy', 'Russia'],
  4: ['Australia', 'Uc', 'Canada', 'New Zealand', 'Ireland'],
  5: ['United States', 'USA', 'US', 'My', 'United Kingdom', 'UK', 'Anh Quoc'],
};
const COUNTRY_TIER = new Map(Object.entries(COUNTRY_TIERS).flatMap(([t, names]) => names.map((n) => [fold(n), +t])));

function destinationTier(value) {
  const parts = Array.isArray(value) ? value : String(value).split(/,|;|\/| - | or | hoặc | hoac /i);
  return Math.max(0, ...parts.map((p) => COUNTRY_TIER.get(fold(p)) || 0));
}

// Residency, by the 34 provinces/cities after the 2025 merger.
const PROVINCE_TIERS = {
  1: ['Nghe An', 'Ha Tinh', 'Quang Tri', 'Thanh Hoa', 'Hai Phong', 'Dong Nai', 'Hue'],
  2: ['Quang Ngai', 'Dak Lak', 'Lam Dong'],
  3: ['Quang Ninh', 'Ninh Binh', 'Bac Ninh'],
  4: ['Thai Nguyen', 'Phu Tho', 'Tuyen Quang', 'Cao Bang', 'Lao Cai', 'Son La', 'Lai Chau', 'Dien Bien', 'Lang Son',
      'Hung Yen', 'Khanh Hoa', 'Gia Lai', 'Tay Ninh', 'Dong Thap', 'An Giang', 'Vinh Long', 'Can Tho', 'Ca Mau'],
  5: ['Ho Chi Minh', 'Ha Noi', 'Da Nang'],
};
// Records still use the 63 pre-merger provinces: each maps to the unit it joined.
const MERGED_INTO = {
  'Binh Duong': 'Ho Chi Minh', 'Ba Ria Vung Tau': 'Ho Chi Minh', 'Vung Tau': 'Ho Chi Minh', 'Saigon': 'Ho Chi Minh', 'HCM': 'Ho Chi Minh',
  'Hai Duong': 'Hai Phong', 'Quang Nam': 'Da Nang', 'Thua Thien Hue': 'Hue', 'Soc Trang': 'Can Tho', 'Hau Giang': 'Can Tho',
  'Vinh': 'Nghe An', 'Quang Binh': 'Quang Tri', 'Binh Phuoc': 'Dong Nai', 'Kon Tum': 'Quang Ngai', 'Phu Yen': 'Dak Lak',
  'Dak Nong': 'Lam Dong', 'Binh Thuan': 'Lam Dong', 'Ha Nam': 'Ninh Binh', 'Nam Dinh': 'Ninh Binh', 'Bac Giang': 'Bac Ninh',
  'Bac Kan': 'Thai Nguyen', 'Vinh Phuc': 'Phu Tho', 'Hoa Binh': 'Phu Tho', 'Ha Giang': 'Tuyen Quang', 'Yen Bai': 'Lao Cai',
  'Thai Binh': 'Hung Yen', 'Ninh Thuan': 'Khanh Hoa', 'Binh Dinh': 'Gia Lai', 'Long An': 'Tay Ninh', 'Tien Giang': 'Dong Thap',
  'Kien Giang': 'An Giang', 'Ben Tre': 'Vinh Long', 'Tra Vinh': 'Vinh Long', 'Bac Lieu': 'Ca Mau', 'Hanoi': 'Ha Noi',
};
const PROVINCE_TIER = new Map(Object.entries(PROVINCE_TIERS).flatMap(([t, names]) => names.map((n) => [fold(n), +t])));
for (const [oldName, unit] of Object.entries(MERGED_INTO)) PROVINCE_TIER.set(fold(oldName), PROVINCE_TIER.get(fold(unit)));

function residencyTier(value) {
  const key = fold(value).replace(/^(thanh pho|tp|tinh) /, '').replace(/ (city|province)$/, '');
  return PROVINCE_TIER.get(key) || 0;
}

// Stone tier mapping
const STONE_TIERS = [
  { name: 'Quartz',   min: 40,  max: 75,  package: 'Standard',  color: '#9CA3AF' },
  { name: 'Agate',    min: 76,  max: 105, package: 'Silver/Economy', color: '#78716C' },
  { name: 'Sapphire', min: 106, max: 135, package: 'Gold/Premium', color: '#2563EB' },
  { name: 'Ruby',     min: 136, max: 165, package: 'Platinum/Business', color: '#DC2626' },
  { name: 'Diamond',  min: 166, max: 200, package: 'Diamond/First Class', color: '#8B5CF6' },
];

function getTierScore(fieldKey, value) {
  if (!value) return 0;
  if (fieldKey === 'leadSource') return LEAD_SOURCE_TIERS[String(value).trim()] || 0;
  if (fieldKey === 'destinationCountry') return destinationTier(value);
  if (fieldKey === 'residency') return residencyTier(value);

  const tiers = FIELD_TIERS[fieldKey];
  if (!tiers) return 0;
  const idx = tiers.indexOf(value);
  if (idx >= 0) return idx + 1;
  return (LEGACY_TIERS[fieldKey] && LEGACY_TIERS[fieldKey][value]) || 0;
}

function calculateRiskScore(studentData) {
  const breakdown = [];
  let totalScore = 0;

  for (const [fieldKey, config] of Object.entries(SCORING_FIELDS)) {
    const value = studentData[fieldKey] || '';
    const tierScore = getTierScore(fieldKey, value);
    const weightedScore = tierScore * config.weight;

    breakdown.push({
      field: config.field,
      fieldKey,
      value,
      tierScore,
      weight: config.weight,
      weightedScore,
    });

    totalScore += weightedScore;
  }

  // Determine stone tier
  let stoneTier = STONE_TIERS[0]; // default Quartz
  for (const tier of STONE_TIERS) {
    if (totalScore >= tier.min && totalScore <= tier.max) {
      stoneTier = tier;
      break;
    }
  }
  // If above max, it's Diamond
  if (totalScore > 200) {
    stoneTier = STONE_TIERS[4];
    totalScore = 200;
  }

  return {
    totalScore,
    maxScore: 200,
    stoneTier: stoneTier.name,
    stonePackage: stoneTier.package,
    stoneColor: stoneTier.color,
    breakdown,
  };
}

module.exports = {
  calculateRiskScore,
  SCORING_FIELDS,
  FIELD_TIERS,
  LEAD_SOURCE_TIERS,
  STONE_TIERS,
  getTierScore,
};
