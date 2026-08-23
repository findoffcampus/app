/**
 * States of origin, and which admission category each one puts a candidate in.
 *
 * OAU admits on three tracks and a candidate is considered on every track they
 * qualify for, taking whichever cut-off is lowest:
 *
 *   merit       everybody, on aggregate alone
 *   catchment   the six states OAU serves — a materially lower bar
 *   ELDS        educationally less developed states, lower again
 *
 * The cut-off file spells some states more than one way ("Cross River",
 * "Cross Rivers", "Cross-River", "Nassarawa"), because it was transcribed from
 * photographs of published tables. `normalise()` is the single place that
 * reconciles them, so a lookup can never silently miss.
 */

/** The six states in OAU's catchment area. */
export const CATCHMENT = ['Osun', 'Oyo', 'Ogun', 'Ondo', 'Ekiti', 'Lagos'];

/** Educationally less developed states, per the national list. */
export const ELDS = [
  'Adamawa', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Ebonyi',
  'Gombe', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara',
  'Nasarawa', 'Niger', 'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe',
  'Zamfara', 'FCT Abuja',
];

/** Every state, for the picker. */
export const STATES = [
  'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue',
  'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu',
  'FCT Abuja', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi',
  'Kogi', 'Kwara', 'Lagos', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo',
  'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara',
];

const CATCHMENT_SET = new Set(CATCHMENT);
const ELDS_SET = new Set(ELDS);

/**
 * Fold a state name written any of the ways the cut-off tables spell it onto
 * the canonical name in STATES.
 */
export function normalise(name) {
  const key = String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, '');

  const aliases = {
    crossriver: 'Cross River',
    crossrivers: 'Cross River',
    nassarawa: 'Nasarawa',
    nasarawa: 'Nasarawa',
    fct: 'FCT Abuja',
    fctabuja: 'FCT Abuja',
    abuja: 'FCT Abuja',
  };
  if (aliases[key]) return aliases[key];

  return STATES.find((s) => s.toLowerCase().replace(/[^a-z]/g, '') === key) ?? null;
}

/**
 * Which tracks a candidate from this state is considered on. Merit always
 * applies — catchment and ELDS are additions, never replacements.
 *
 * @returns {('merit'|'catchment'|'elds')[]}
 */
export function tracksFor(state) {
  const s = normalise(state);
  const tracks = ['merit'];
  if (s && CATCHMENT_SET.has(s)) tracks.push('catchment');
  if (s && ELDS_SET.has(s)) tracks.push('elds');
  return tracks;
}

export const TRACK_LABEL = {
  merit: 'Merit',
  catchment: 'Catchment',
  elds: 'ELDS',
};
