/**
 * Canonical WAEC/NECO subject names.
 *
 * The brochure spells the same subject several ways — "Agric. Science",
 * "Agriculture", "Agricultural Science" are one subject; so are "CRK/IRK" and
 * "CRS/IRS"; so are "Principles of Account", "Accounting" and "Principles of
 * Accounts". Everything downstream uses the names in this file, so a course's
 * subject pool and a student's grade row can never fail to match over spelling.
 */

export const SUBJECTS = [
  'English Language',
  'Mathematics',
  'Further Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'Agricultural Science',
  'Economics',
  'Geography',
  'Government',
  'History',
  'Literature in English',
  'Civic Education',
  'Christian Religious Studies',
  'Islamic Religious Studies',
  'Yoruba',
  'Igbo',
  'Hausa',
  'French',
  'Arabic',
  'Fine Arts',
  'Music',
  'Technical Drawing',
  'Financial Accounting',
  'Commerce',
  'Computer Studies',
  'Food and Nutrition',
  'Home Economics',
  'Health Science',
  'Integrated Science',
  'General Science',
  'Physical and Health Education',
  'Social Studies',
  'Building Construction',
  'Land Surveying',
  'Animal Husbandry',
  'Catering Craft Practice',
  'Garment Making',
  'Cosmetology',
  'Photography',
  'Office Practice',
  'Marketing',
  'Secretarial Studies',
  'Insurance',
  'Book Keeping',
];

/** Every subject except English, which is compulsory everywhere and pre-filled. */
export const OTHER_SUBJECTS = SUBJECTS.filter((s) => s !== 'English Language');
