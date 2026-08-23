/**
 * Nigerian phone numbers, normalised for wa.me.
 *
 * WHY THIS EXISTS AS ITS OWN FILE
 *
 * `wa.me/<number>` needs the full international form with no plus and no
 * leading zero. Students type `0801 234 5678`, which is the only form most of
 * them have ever written down. Stripping non-digits — the obvious thing, and
 * what the contact button did first — leaves `08012345678`, and wa.me answers
 * that with "phone number shared via url is invalid". Every single message
 * button in the app would have failed, silently, in a way that looks like the
 * seller's fault.
 *
 * So there is one conversion, used by both the place a number is saved and the
 * place it is spent.
 */

const NG = '234';

/**
 * @returns {string|null} digits only, international form, or null if it cannot
 *          possibly be a Nigerian mobile number.
 */
export function toInternational(raw) {
  let d = String(raw ?? '').replace(/\D/g, '');
  if (!d) return null;

  // 00234... — the other way people write an international prefix.
  if (d.startsWith('00')) d = d.slice(2);

  // 2348012345678 — already correct.
  if (d.startsWith(NG) && d.length === 13) return d;

  // 08012345678 — the local form almost everyone types.
  if (d.startsWith('0') && d.length === 11) return NG + d.slice(1);

  // 8012345678 — the local form with the zero already dropped.
  if (d.length === 10 && /^[789]/.test(d)) return NG + d;

  // Anything else is either a landline, a typo, or another country. Returning
  // null makes the caller say so rather than building a broken link.
  return null;
}

/** How it should be shown back to the person who typed it. */
export function forDisplay(raw) {
  const intl = toInternational(raw);
  if (!intl) return String(raw ?? '');
  const rest = intl.slice(3);
  return `0${rest.slice(0, 3)} ${rest.slice(3, 6)} ${rest.slice(6)}`;
}

export const isValid = (raw) => toInternational(raw) !== null;
