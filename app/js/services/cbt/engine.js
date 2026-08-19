/**
 * CBT quiz engine — pure state machine.
 *
 * No DOM, no network, no globals. The engine owns quiz state and nothing else,
 * which is what makes it testable and what lets the same engine drive the modal
 * on mobile, the docked pane on desktop, and a review pass afterwards.
 *
 * ── The one structural change from the original engine ──────────────────────
 * Grading is INJECTED, not baked in. The original held `correct` on every
 * question in the browser and compared locally:
 *
 *     const isCorrect = (index === data.correct);
 *     ...
 *     const coinsEarned = score * 2;      // written straight to the database
 *
 * That is fine while coins are a scoreboard. It stops being fine the moment
 * coins buy airtime, because the answer key is sitting in memory and the score
 * is whatever the client says it is. So the engine takes a `grade` function:
 * locally that compares in-memory (dev, practice mode), and in production it
 * calls the server, which holds the key and awards the coins itself.
 *
 * The engine never computes a coin value. It reports what happened; awarding is
 * the server's business.
 */

/**
 * @typedef {object} Question
 * @property {string|number} id
 * @property {string} q                 question text
 * @property {string[]} options
 * @property {number} [correct]         present only in local/practice grading
 * @property {string[]} [explanations]
 */

/**
 * @param {object} cfg
 * @param {Question[]} cfg.questions
 * @param {(questionId, choiceIndex) => Promise<{correct: boolean, correctIndex?: number, explanation?: string}>} [cfg.grade]
 * @param {boolean} [cfg.revealAnswers=true]  show correct answer + explanation immediately
 */
export function createQuizSession({ questions, grade, revealAnswers = true }) {
  if (!Array.isArray(questions) || questions.length === 0) {
    throw new Error('createQuizSession: questions must be a non-empty array');
  }

  const total = questions.length;
  const answers = new Map();          // index -> { choice, correct, correctIndex, explanation }
  let current = 0;
  let finished = false;

  /** Default grader: local comparison. Practice mode only — never for coins. */
  const localGrade = async (questionId, choiceIndex) => {
    const q = questions.find((x) => x.id === questionId);
    const correctIndex = q?.correct;
    return {
      correct: choiceIndex === correctIndex,
      correctIndex,
      explanation: q?.explanations?.[choiceIndex],
    };
  };

  const grader = grade ?? localGrade;

  /* ------------------------------------------------------------ reading -- */

  function question(i = current) {
    const q = questions[i];
    if (!q) return null;
    // Never hand the answer key to the view layer. The view learns the correct
    // index only after an answer is graded, and only if reveal is on.
    const { correct, explanations, ...safe } = q;
    return { ...safe, index: i, number: i + 1 };
  }

  function answerFor(i = current) {
    return answers.get(i) ?? null;
  }

  function stats() {
    let correct = 0;
    let wrong = 0;
    for (const a of answers.values()) {
      if (a.correct) correct += 1; else wrong += 1;
    }
    return {
      total,
      answered: answers.size,
      left: total - answers.size,
      correct,
      wrong,
    };
  }

  /** One entry per question, for the question map grid. */
  function map() {
    return Array.from({ length: total }, (_, i) => ({
      number: i + 1,
      index: i,
      answered: answers.has(i),
      correct: answers.get(i)?.correct ?? null,
      current: i === current,
    }));
  }

  /* ----------------------------------------------------------- answering -- */

  async function select(choiceIndex) {
    if (finished) return { ignored: 'finished' };
    if (answers.has(current)) return { ignored: 'already-answered' };

    const q = questions[current];
    const result = await grader(q.id, choiceIndex);

    const record = {
      choice: choiceIndex,
      correct: !!result.correct,
      // Withheld unless the quiz is configured to reveal as it goes.
      correctIndex: revealAnswers ? result.correctIndex : undefined,
      explanation: revealAnswers ? result.explanation : undefined,
    };

    answers.set(current, record);
    return { ...record, index: current };
  }

  /* --------------------------------------------------------- navigation -- */

  function jumpTo(i) {
    if (i < 0 || i >= total) return false;
    current = i;
    return true;
  }

  const next = () => jumpTo(current + 1);
  const prev = () => jumpTo(current - 1);
  const isLast = () => current === total - 1;

  /* ------------------------------------------------------------- finish -- */

  function finish() {
    finished = true;
    const s = stats();

    return {
      ...s,
      score: s.correct,
      percentage: Math.round((s.correct / total) * 100),
      // Per-question outcome in order — drives the performance chart and lets
      // the server verify the client and its own tally agree.
      timeline: Array.from({ length: total }, (_, i) => ({
        number: i + 1,
        answered: answers.has(i),
        correct: answers.get(i)?.correct ?? null,
      })),
    };
  }

  return {
    // reading
    question, answerFor, stats, map,
    get index() { return current; },
    get total() { return total; },
    get isFinished() { return finished; },
    // acting
    select, next, prev, jumpTo, isLast, finish,
  };
}

/**
 * Grade band for a finished quiz. Kept here rather than in the view so the
 * same thresholds apply wherever a result is shown.
 */
export function gradeBand(percentage) {
  if (percentage >= 70) return { badge: 'A+', title: 'Unstoppable', tone: 'success' };
  if (percentage >= 50) return { badge: 'B', title: 'Good job', tone: 'warning' };
  return { badge: 'F', title: "Don't give up", tone: 'danger' };
}
