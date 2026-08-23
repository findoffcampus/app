/**
 * OAU O'level subject requirements, per course.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * Source: the OAU "Requirements for Admission into Part I and Direct Entry"
 * brochure, O/Level Requirements column. Course and faculty names here match
 * `oau_cutoffs.json` EXACTLY, because that is the join key — the brochure and
 * the cut-off tables disagree on names ("Nursing" vs "Nursing Science",
 * "Metallurgical and Materials Engineering" vs "Materials Science and
 * Engineering"), and the cut-off spelling wins.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Shape of a course:
 *
 *   required   subjects OAU names outright. Locked in the UI — the student may
 *              edit the grade, never the subject.
 *   groups     [{ pick: n, from: [...] }] — "and any 2 from ...". A course may
 *              have more than one group, because the brochure often says "one
 *              from A/B and one from C/D/E", and collapsing those into a single
 *              pool would let a student pick two out of the same half.
 *   inferred   true when the brochure has no row for this course and the rule
 *              is the faculty's own uniform pattern. Shown to the student
 *              rather than hidden, because an inferred rule is a guess.
 *
 * required.length + sum(groups.pick) is always 5. `assertShape()` at the bottom
 * checks it at module load, so a typo fails loudly instead of quietly producing
 * an aggregate built from the wrong number of subjects.
 */

/* ------------------------------------------------------------------ pools -- */

const CRS_IRS = ['Christian Religious Studies', 'Islamic Religious Studies'];
const NIG_LANG = ['Yoruba', 'Igbo', 'Hausa'];

/* The fifth slot for College of Health Sciences courses.
 *
 * The brochure fixes all five (English, Maths, Physics, Chemistry, Biology),
 * but OAU in practice counts the four UTME subjects plus whichever remaining
 * subject the candidate scored highest in. Mathematics leads the list because
 * it is what most candidates end up using. */
const MED_FIFTH = [
  'Mathematics', 'Further Mathematics', 'Economics', 'Civic Education',
  'Geography', 'Agricultural Science', 'Government', 'Computer Studies',
  'Literature in English', 'Financial Accounting', 'Food and Nutrition',
  'Health Science', 'Technical Drawing', 'History', 'French', 'Fine Arts',
  'Music', 'Home Economics', ...CRS_IRS, ...NIG_LANG,
];

/** Engineering's fifth subject — the Faculty of Technology standard. */
const ENG_FIFTH = [
  'Biology', 'Agricultural Science', 'Economics', 'Geography',
  'Further Mathematics',
];

/** Arts and Social Science subjects, for the Mass Communication family. */
const ARTS_SOCIAL = [
  'Government', 'Economics', 'Geography', 'History', 'Fine Arts', 'Music',
  'Civic Education', 'Financial Accounting', 'Commerce', 'French', 'Arabic',
  'Computer Studies', 'Social Studies', ...CRS_IRS, ...NIG_LANG,
];

/** The Faculty of Arts "4 others" pool, which most Arts courses share. */
const ARTS_FOUR = [
  'Literature in English', 'History', 'Government', 'Geography', 'Economics',
  'Mathematics', 'French', 'Fine Arts', 'Music', 'Civic Education',
  'Financial Accounting', 'Biology', 'Chemistry', 'Physics',
  'Agricultural Science', 'Home Economics', 'Food and Nutrition',
  'Computer Studies', 'Arabic', ...CRS_IRS, ...NIG_LANG,
];

/* The Faculty of Education pool, quoted from the Education (History) row. The
   brochure then refers other Education courses back to it by name — "English
   plus any 4 as listed in Education History above" — so it is the faculty's own
   catch-all rather than an invention of ours. */
const EDU_BROAD = [
  'Mathematics', 'Biology', 'Chemistry', 'Physics', 'Economics', 'Geography',
  'Government', 'History', 'Literature in English', 'French', 'Arabic',
  'Fine Arts', 'Music', 'Agricultural Science', 'Food and Nutrition',
  'Home Economics', 'Financial Accounting', 'Further Mathematics',
  'Technical Drawing', 'Building Construction', 'Land Surveying',
  'Physical and Health Education', 'Social Studies', 'Integrated Science',
  'Civic Education', 'Computer Studies', ...CRS_IRS, ...NIG_LANG,
];

/** The five every Faculty of Science course requires. */
const SCIENCE_FIVE = ['English Language', 'Mathematics', 'Physics', 'Chemistry', 'Biology'];

/* ---------------------------------------------------------------- courses -- */

export const COURSES = [

  /* ========================================== College of Health Sciences ==
     Four UTME subjects locked; the fifth is the candidate's best remaining
     subject, defaulting to Mathematics. */

  ...['Medicine and Surgery', 'Dentistry', 'Nursing Science', 'Medical Rehabilitation']
    .map((name) => ({
      faculty: 'College of Health Sciences',
      name,
      required: ['English Language', 'Physics', 'Chemistry', 'Biology'],
      groups: [{ pick: 1, from: MED_FIFTH, suggest: true }],
      note: 'Most candidates use Mathematics as the fifth subject. If you scored higher '
          + 'in another subject, pick that one instead.',
    })),

  {
    faculty: 'College of Health Sciences',
    name: 'Human Nutrition and Dietetics',
    required: ['English Language', 'Physics', 'Chemistry', 'Biology'],
    groups: [{ pick: 1, from: MED_FIFTH, suggest: true }],
    inferred: true,
  },

  /* ====================================================== Pharmacy ======= */

  {
    faculty: 'Faculty of Pharmacy',
    name: 'Pharmacy',
    required: SCIENCE_FIVE,
    groups: [],
  },

  /* =============================================== Social Sciences ======= */

  {
    faculty: 'Faculty of Social Sciences',
    name: 'Economics',
    required: ['English Language', 'Mathematics', 'Economics'],
    groups: [
      { pick: 1, from: ['Government', 'Geography'] },
      { pick: 1, from: ['Biology', 'Agricultural Science', 'Civic Education', 'History',
                        'Literature in English', 'Chemistry', 'Physics',
                        'Further Mathematics', 'Computer Studies', ...CRS_IRS, 'Yoruba'] },
    ],
  },
  {
    faculty: 'Faculty of Social Sciences',
    name: 'Demography & Social Statistics',
    required: ['English Language', 'Mathematics', 'Economics'],
    groups: [{ pick: 2, from: ['Geography', 'Government', 'Chemistry', 'Physics', 'Biology',
                               'Agricultural Science', 'Further Mathematics',
                               'Civic Education'] }],
  },
  {
    faculty: 'Faculty of Social Sciences',
    name: 'Geography',
    required: ['English Language', 'Mathematics', 'Geography'],
    groups: [{ pick: 2, from: ['Economics', 'Government', 'Chemistry', 'Physics', 'Biology',
                               'Agricultural Science', 'Civic Education', 'Computer Studies',
                               'Animal Husbandry', 'Cosmetology', 'Marketing',
                               ...CRS_IRS, 'Yoruba'] }],
  },
  {
    faculty: 'Faculty of Social Sciences',
    name: 'Political Science',
    required: ['English Language', 'Mathematics', 'Government'],
    groups: [{ pick: 2, from: ['Economics', 'Geography', 'Literature in English',
                               'Civic Education', 'Computer Studies', 'Physics',
                               'Chemistry', 'Biology', 'Agricultural Science',
                               ...CRS_IRS, 'Yoruba'] }],
  },
  {
    faculty: 'Faculty of Social Sciences',
    name: 'Psychology',
    required: ['English Language', 'Mathematics', 'Economics'],
    groups: [{ pick: 2, from: ['Government', 'Biology', 'Geography', 'Physics', 'Chemistry',
                               'History', 'Literature in English', 'Agricultural Science',
                               'Computer Studies', 'Civic Education', 'Garment Making',
                               'Catering Craft Practice', ...CRS_IRS, 'Yoruba'] }],
  },
  {
    faculty: 'Faculty of Social Sciences',
    name: 'Sociology & Anthropology',
    required: ['English Language', 'Mathematics'],
    groups: [{ pick: 3, from: ['Literature in English', 'Physics', 'Chemistry', 'Economics',
                               'Geography', 'Government', 'Fine Arts', 'Music', 'History',
                               'Biology', 'Agricultural Science', 'Computer Studies',
                               ...CRS_IRS, 'Yoruba'] }],
  },
  {
    faculty: 'Faculty of Social Sciences',
    name: 'Entrepreneurship',
    required: ['English Language', 'Mathematics'],
    groups: [
      { pick: 1, from: ['Economics', 'Government', 'Geography'] },
      { pick: 2, from: ['Civic Education', 'Physics', 'Chemistry', 'Biology',
                        'Agricultural Science', 'Computer Studies', 'Fine Arts', 'Music',
                        'Literature in English', 'Financial Accounting',
                        ...CRS_IRS, ...NIG_LANG] },
    ],
  },
  ...['Mass Communication', 'Film Production', 'Broadcast Journalism',
      'Information Science & Media Studies'].map((name) => ({
    faculty: 'Faculty of Social Sciences',
    name,
    required: ['English Language', 'Mathematics', 'Literature in English'],
    groups: [{ pick: 2, from: ARTS_SOCIAL }],
  })),

  /* ========================================================== Law ======== */

  {
    faculty: 'Faculty of Law',
    name: 'Law',
    required: ['English Language', 'Literature in English'],
    groups: [{ pick: 3, from: ['Government', 'History', 'French', 'Mathematics', 'Economics',
                               'Physics', 'Chemistry', 'Biology', 'Agricultural Science',
                               'Financial Accounting', ...CRS_IRS] }],
  },

  /* ================================================ Administration ======= */

  {
    faculty: 'Faculty of Administration',
    name: 'International Relations',
    required: ['English Language', 'Mathematics', 'Government'],
    groups: [{ pick: 2, from: ['Economics', 'Geography', 'History',
                               'Literature in English', 'Computer Studies'] }],
  },
  {
    faculty: 'Faculty of Administration',
    name: 'Local Government and Development Studies',
    required: ['English Language', 'Mathematics', 'Government'],
    groups: [{ pick: 2, from: ['Financial Accounting', 'Economics', 'Geography',
                               'History', 'Computer Studies', 'Yoruba'] }],
  },
  ...['Management and Accounting', 'Business Administration'].map((name) => ({
    faculty: 'Faculty of Administration',
    name,
    required: ['English Language', 'Mathematics', 'Economics'],
    groups: [{ pick: 2, from: ['Financial Accounting', 'Government', 'Geography',
                               'Literature in English', 'Biology', 'Computer Studies',
                               'Yoruba'] }],
  })),
  {
    faculty: 'Faculty of Administration',
    name: 'Public Administration',
    required: ['English Language', 'Mathematics', 'Government'],
    groups: [{ pick: 2, from: ['Economics', 'History', 'Geography', 'Literature in English',
                               'Biology', 'Financial Accounting', 'Civic Education',
                               'Computer Studies', 'Yoruba', ...CRS_IRS] }],
  },

  /* ============================== Environmental Design and Management ==== */

  {
    faculty: 'Faculty of Environmental Design and Management',
    name: 'Architecture',
    required: ['English Language', 'Mathematics', 'Physics'],
    groups: [{ pick: 2, from: ['Fine Arts', 'Technical Drawing', 'Economics', 'Chemistry',
                               'Geography', 'Biology', 'Agricultural Science'] }],
  },
  {
    faculty: 'Faculty of Environmental Design and Management',
    name: 'Building',
    required: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
    groups: [{ pick: 1, from: ['Technical Drawing', 'Economics', 'Further Mathematics',
                               'Fine Arts', 'Geography', 'Land Surveying',
                               'Building Construction'] }],
  },
  {
    faculty: 'Faculty of Environmental Design and Management',
    name: 'Surveying & Geoinformatics',
    required: ['English Language', 'Mathematics', 'Physics'],
    groups: [
      { pick: 1, from: ['Chemistry', 'Geography'] },
      { pick: 1, from: ['Economics', 'Biology', 'Further Mathematics', 'Technical Drawing'] },
    ],
  },
  {
    faculty: 'Faculty of Environmental Design and Management',
    name: 'Quantity Surveying',
    required: ['English Language', 'Mathematics', 'Physics'],
    groups: [{ pick: 2, from: ['Chemistry', 'Technical Drawing', 'Geography', 'Economics',
                               'Biology', 'Further Mathematics'] }],
  },
  {
    faculty: 'Faculty of Environmental Design and Management',
    name: 'Urban & Regional Planning',
    required: ['English Language', 'Mathematics', 'Geography', 'Economics'],
    groups: [{ pick: 1, from: ['Biology', 'Physics', 'Chemistry', 'Technical Drawing',
                               'Fine Arts', 'History', 'Government'] }],
  },
  {
    faculty: 'Faculty of Environmental Design and Management',
    name: 'Estate Management',
    required: ['English Language', 'Mathematics', 'Economics'],
    groups: [
      { pick: 1, from: ['Chemistry', 'Physics', 'Biology', 'Geography',
                        'Building Construction', 'Technical Drawing', 'Fine Arts'] },
      { pick: 1, from: ['Agricultural Science', 'Financial Accounting', 'Food and Nutrition',
                        'Literature in English', 'Government', 'Further Mathematics',
                        'Home Economics', 'Yoruba', ...CRS_IRS] },
    ],
  },
  {
    faculty: 'Faculty of Environmental Design and Management',
    name: 'Fine & Applied Arts',
    required: ['English Language'],
    groups: [
      { pick: 1, from: ['Biology', 'Chemistry', 'Physics', 'Agricultural Science',
                        'Integrated Science', 'General Science', 'Health Science'] },
      { pick: 3, from: ARTS_FOUR.filter((s) => s !== 'Commerce') },
    ],
    note: 'Commerce, Book Keeping and Shorthand are excluded by the brochure.',
  },

  /* ========================================================= Arts ======== */

  {
    faculty: 'Faculty of Arts',
    name: 'Dramatic Arts',
    required: ['English Language', 'Literature in English'],
    groups: [{ pick: 3, from: [...ARTS_FOUR.filter((s) => s !== 'Literature in English'),
                               'Catering Craft Practice', 'Animal Husbandry',
                               'Garment Making', 'Cosmetology', 'Photography',
                               'Office Practice'] }],
  },
  ...['English Language', 'Literature in English'].map((name) => ({
    faculty: 'Faculty of Arts',
    name,
    required: ['English Language', 'Literature in English'],
    groups: [{ pick: 3, from: ['History', 'French', 'Music', 'Fine Arts', 'Government',
                               'Geography', 'Economics', 'Civic Education',
                               'Financial Accounting', 'Arabic', ...CRS_IRS, ...NIG_LANG] }],
  })),
  ...['French', 'German', 'Portuguese'].map((name) => ({
    faculty: 'Faculty of Arts',
    name,
    required: ['English Language'],
    groups: [{ pick: 4, from: ARTS_FOUR }],
  })),
  ...['History', 'Yoruba', 'Linguistics', 'Music', 'Religious Studies'].map((name) => ({
    faculty: 'Faculty of Arts',
    name,
    required: ['English Language'],
    groups: [{ pick: 4, from: ARTS_FOUR }],
  })),
  {
    faculty: 'Faculty of Arts',
    name: 'Philosophy',
    required: ['English Language'],
    groups: [{ pick: 4, from: ARTS_FOUR.filter((s) => s !== 'Mathematics') }],
    note: 'Philosophy also needs at least a PASS in Mathematics, which does not '
        + 'count towards the five subjects scored here.',
  },

  /* ====================================================== Science ======== */

  ...['Applied Geophysics', 'Biochemistry', 'Botany', 'Chemistry', 'Engineering Physics',
      'Geology', 'Industrial Chemistry', 'Mathematics', 'Microbiology', 'Physics',
      'Statistics', 'Zoology'].map((name) => ({
    faculty: 'Faculty of Science',
    name,
    required: SCIENCE_FIVE,
    groups: [],
  })),
  {
    faculty: 'Faculty of Science',
    name: 'Science Laboratory Technology',
    required: SCIENCE_FIVE,
    groups: [],
    inferred: true,
  },

  /* =================================================== Technology ======== */

  ...['Agricultural and Environmental Engineering', 'Civil Engineering',
      'Electronic and Electrical Engineering', 'Food Science and Technology',
      'Mechanical Engineering', 'Materials Science and Engineering'].map((name) => ({
    faculty: 'Faculty of Technology',
    name,
    required: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
    groups: [{ pick: 1, from: ENG_FIFTH }],
  })),
  {
    faculty: 'Faculty of Technology',
    name: 'Chemical Engineering',
    required: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
    groups: [{ pick: 1, from: ['Biology', 'Agricultural Science', 'Further Mathematics'] }],
  },
  {
    faculty: 'Faculty of Technology',
    name: 'Aerospace Engineering',
    required: ['English Language', 'Mathematics', 'Physics', 'Chemistry',
               'Further Mathematics'],
    groups: [],
  },

  /* ================================ Computing Science and Engineering ==== */

  {
    faculty: 'Faculty of Computing Science and Engineering',
    name: 'Computer Engineering',
    required: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
    groups: [{ pick: 1, from: ['Biology', 'Agricultural Science', 'Economics',
                               'Further Mathematics'] }],
  },
  ...['Computer Science with Economics', 'Computer Science with Mathematics'].map((name) => ({
    faculty: 'Faculty of Computing Science and Engineering',
    name,
    required: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
    groups: [{ pick: 1, from: ENG_FIFTH }],
  })),
  ...['Cybersecurity', 'Information and Communication Technology', 'Information System',
      'Software Engineering'].map((name) => ({
    faculty: 'Faculty of Computing Science and Engineering',
    name,
    required: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
    groups: [{ pick: 1, from: ENG_FIFTH }],
    inferred: true,
  })),

  /* ================================================== Agriculture ======== */

  ...['Agricultural Economics', 'Agricultural Extension and Rural Development',
      'Animal Sciences', 'Soil Science and Land Resources Management'].map((name) => ({
    faculty: 'Faculty of Agriculture',
    name,
    required: ['English Language', 'Mathematics', 'Chemistry'],
    groups: [{ pick: 2, from: ['Biology', 'Agricultural Science', 'Physics', 'Economics',
                               'Geography', 'Further Mathematics'] }],
  })),
  {
    faculty: 'Faculty of Agriculture',
    name: 'Crop Production and Protection',
    required: ['English Language', 'Mathematics', 'Chemistry'],
    groups: [{ pick: 2, from: ['Physics', 'Biology', 'Agricultural Science', 'Geography',
                               'Further Mathematics'] }],
  },
  {
    faculty: 'Faculty of Agriculture',
    name: 'Forestry and Wild Life',
    required: ['English Language', 'Mathematics', 'Chemistry'],
    groups: [{ pick: 2, from: ['Biology', 'Agricultural Science', 'Physics', 'Economics',
                               'Geography', 'Further Mathematics'] }],
    inferred: true,
  },
  {
    faculty: 'Faculty of Agriculture',
    name: 'Family, Nutrition and Consumer Sciences',
    required: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
    groups: [{ pick: 1, from: ['Biology', 'Agricultural Science'] }],
  },

  /* ==================================================== Education ======== */

  ...['Education History', 'Education Fine Arts', 'Education French',
      'Education Music', 'Educational Management'].map((name) => ({
    faculty: 'Faculty of Education',
    name,
    required: ['English Language'],
    groups: [{ pick: 4, from: EDU_BROAD }],
  })),
  ...['Adult Education', 'Educational Technology', 'Library and Information Science',
      'Early Childhood and Primary Education', 'Computer Education',
      'Education Home Economics', 'Education Agricultural Science'].map((name) => ({
    faculty: 'Faculty of Education',
    name,
    required: ['English Language'],
    groups: [{ pick: 4, from: EDU_BROAD }],
    inferred: true,
  })),
  ...['Education English', 'Language & Communication Arts'].map((name) => ({
    faculty: 'Faculty of Education',
    name,
    required: ['English Language', 'Literature in English'],
    groups: [{ pick: 3, from: ['History', 'Government', 'French', 'Biology',
                               'Agricultural Science', 'Food and Nutrition',
                               ...CRS_IRS, ...NIG_LANG] }],
  })),
  {
    faculty: 'Faculty of Education',
    name: 'Education Religious Studies',
    required: ['English Language'],
    groups: [
      { pick: 1, from: CRS_IRS },
      { pick: 3, from: ['Literature in English', 'History', 'Government', 'French',
                        'Economics', 'Geography', 'Biology', 'Agricultural Science',
                        'Food and Nutrition', ...NIG_LANG] },
    ],
  },
  {
    faculty: 'Faculty of Education',
    name: 'Education Yoruba',
    required: ['English Language', 'Yoruba'],
    groups: [{ pick: 3, from: ['Government', 'Economics', 'Geography',
                               'Agricultural Science', 'Food and Nutrition', 'French',
                               'Literature in English', 'Biology', ...CRS_IRS] }],
  },
  {
    faculty: 'Faculty of Education',
    name: 'Education Biology',
    required: ['English Language', 'Biology', 'Chemistry', 'Mathematics'],
    groups: [{ pick: 1, from: ['Agricultural Science', 'Food and Nutrition', 'Physics',
                               'Health Science'] }],
  },
  {
    faculty: 'Faculty of Education',
    name: 'Education Chemistry',
    required: ['English Language', 'Mathematics', 'Chemistry'],
    groups: [{ pick: 2, from: ['Physics', 'Biology', 'Agricultural Science'] }],
  },
  {
    faculty: 'Faculty of Education',
    name: 'Education Mathematics',
    required: ['English Language', 'Mathematics'],
    groups: [
      { pick: 1, from: ['Physics', 'Chemistry'] },
      { pick: 2, from: ['Further Mathematics', 'Biology', 'Agricultural Science',
                        'Food and Nutrition', 'Technical Drawing'] },
    ],
  },
  ...['Mathematics / Integrated Science', 'Education Physics'].map((name) => ({
    faculty: 'Faculty of Education',
    name,
    required: ['English Language', 'Mathematics'],
    groups: [{ pick: 3, from: ['Biology', 'Chemistry', 'Physics', 'General Science',
                               'Agricultural Science', 'Food and Nutrition',
                               'Health Science', 'Technical Drawing'] }],
  })),
  {
    faculty: 'Faculty of Education',
    name: 'Education Economics',
    required: ['English Language', 'Mathematics', 'Economics'],
    groups: [{ pick: 2, from: ['Government', 'Geography', 'Financial Accounting',
                               ...CRS_IRS, ...NIG_LANG] }],
  },
  {
    faculty: 'Faculty of Education',
    name: 'Education Geography',
    required: ['English Language', 'Mathematics', 'Geography'],
    groups: [{ pick: 2, from: ['Economics', 'Government', 'Biology', 'Agricultural Science',
                               'Food and Nutrition', 'Chemistry', ...CRS_IRS, ...NIG_LANG] }],
  },
  {
    faculty: 'Faculty of Education',
    name: 'Education Political Science',
    required: ['English Language', 'Mathematics', 'Government'],
    groups: [{ pick: 2, from: ['Economics', 'Geography', 'History'] }],
  },
  {
    faculty: 'Faculty of Education',
    name: 'Education Social Studies',
    required: ['English Language'],
    groups: [
      { pick: 1, from: ['Economics', 'Government', 'Social Studies', 'Geography'] },
      { pick: 3, from: ['History', 'Music', 'Fine Arts', 'Home Economics',
                        'Literature in English', 'Financial Accounting',
                        'Agricultural Science', 'Physics', 'Chemistry', 'Biology',
                        'Integrated Science', 'Physical and Health Education',
                        ...CRS_IRS] },
    ],
  },
  {
    faculty: 'Faculty of Education',
    name: 'Guidance and Counselling',
    required: ['English Language', 'Mathematics'],
    groups: [{ pick: 3, from: ['Literature in English', 'History', 'Government', 'French',
                               'Fine Arts', 'Physics', 'Chemistry', 'Biology',
                               'Integrated Science', 'Geography', 'Further Mathematics',
                               'Secretarial Studies', 'Agricultural Science',
                               'Food and Nutrition', 'Economics', 'Technical Drawing',
                               'Physical and Health Education', 'Music',
                               ...CRS_IRS, ...NIG_LANG] }],
  },
  ...['Physical and Health Education', 'Human Kinetics Education', 'Health Education']
    .map((name, i) => ({
      faculty: 'Faculty of Education',
      name,
      required: ['English Language'],
      groups: [{ pick: 4, from: ['Mathematics', 'Physics', 'Chemistry',
                                 'Agricultural Science', 'Food and Nutrition', 'Geography',
                                 'Economics', 'Government', 'Biology', 'Health Science',
                                 'Integrated Science', 'Literature in English', 'History',
                                 ...CRS_IRS] }],
      inferred: i > 0,
    })),
];

/* ------------------------------------------------------------- accessors -- */

/** Faculty name -> courses, in the order the brochure lists them. */
export function byFaculty() {
  const out = new Map();
  for (const c of COURSES) {
    if (!out.has(c.faculty)) out.set(c.faculty, []);
    out.get(c.faculty).push(c);
  }
  return out;
}

export function findCourse(faculty, name) {
  return COURSES.find((c) => c.faculty === faculty && c.name === name) ?? null;
}

/** Total O'level slots a course scores. Always 5, but derived rather than assumed. */
export function slotCount(course) {
  return course.required.length
       + course.groups.reduce((n, g) => n + g.pick, 0);
}

/* Fail at load, not at calculation time. A course whose slots do not add to
   five would silently divide by the wrong number and hand an aspirant a wrong
   aggregate, which is the one bug in this tool that actually costs somebody
   something. */
function assertShape() {
  const bad = COURSES.filter((c) => slotCount(c) !== 5);
  if (bad.length) {
    throw new Error(
      `OAU course data: ${bad.length} course(s) do not total 5 O'level subjects — `
      + bad.map((c) => `${c.name} (${slotCount(c)})`).join(', '),
    );
  }
}

assertShape();

/**
 * Flatten a course into the five rows the form renders, in order.
 *
 * Only English Language is locked, and only because all 106 courses require it —
 * that is true by construction, not by policy. Everything else is PREFILLED and
 * editable.
 *
 * The distinction matters: this app does not set OAU admission policy, and OAU
 * revises its requirements without telling anybody. Rendering a transcribed
 * brochure as an unchallengeable constraint would claim an authority we do not
 * have, and would turn a stale copy of the brochure into a wall the student
 * cannot get around until we ship an update. The autofill is here to save taps.
 *
 * `suggested` is the same list for every open row on a course — its brochure
 * subjects plus every pool it draws on — so the expected answers sit at the top
 * of the picker while the full subject list stays reachable underneath.
 *
 * @returns {{locked: boolean, subject: string|null, suggested: string[]}[]}
 */
export function slotsFor(course) {
  const suggested = [];
  const seen = new Set();
  const add = (s) => { if (!seen.has(s) && s !== 'English Language') { seen.add(s); suggested.push(s); } };

  course.required.forEach(add);
  course.groups.forEach((g) => g.from.forEach(add));

  const slots = course.required.map((subject) => ({
    locked: subject === 'English Language',
    subject,
    suggested,
  }));

  course.groups.forEach((g) => {
    // Pool size is a decent default for whether to prefill — filling four rows
    // out of a twenty-six-subject pool would look like the app knew something it
    // does not — but a group can override it. The medical fifth slot has a long
    // pool AND a well-known usual answer, and the heuristic alone gets that case
    // exactly backwards.
    const prefill = g.suggest ?? (g.from.length <= 8);
    for (let i = 0; i < g.pick; i += 1) {
      slots.push({
        locked: false,
        subject: prefill ? g.from[i] ?? g.from[0] : null,
        suggested,
      });
    }
  });

  return slots;
}
