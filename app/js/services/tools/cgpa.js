/**
 * CGPA calculator.
 *
 * Nigerian 5-point scale, which is unambiguous and identical across OAU faculties:
 * CGPA = Σ(grade point × course units) ÷ Σ(course units)
 */

export const GRADE_POINTS = { A: 5, B: 4, C: 3, D: 2, E: 1, F: 0 };

export const CLASSES = [
  { min: 4.5, label: 'First Class' },
  { min: 3.5, label: 'Second Class Upper' },
  { min: 2.4, label: 'Second Class Lower' },
  { min: 1.5, label: 'Third Class' },
  { min: 1.0, label: 'Pass' },
  { min: 0.0, label: 'Fail' },
];

export function classify(cgpa) {
  return CLASSES.find((c) => cgpa >= c.min)?.label ?? 'Fail';
}

/**
 * @param {{grade: string, units: number}[]} courses
 * @returns {{cgpa: number, totalUnits: number, totalPoints: number, classLabel: string}|null}
 */
export function computeCGPA(courses) {
  let totalUnits = 0;
  let totalPoints = 0;

  for (const { grade, units } of courses) {
    const gp = GRADE_POINTS[String(grade).toUpperCase()];
    const u = Number(units);

    if (gp === undefined || !Number.isFinite(u) || u <= 0) continue;

    totalUnits += u;
    totalPoints += gp * u;
  }

  if (totalUnits === 0) return null;

  const cgpa = totalPoints / totalUnits;

  return {
    cgpa: Math.round(cgpa * 100) / 100,
    totalUnits,
    totalPoints,
    classLabel: classify(cgpa),
  };
}
