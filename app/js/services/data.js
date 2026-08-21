/**
 * Everything the services app is allowed to ask the server, in one place.
 *
 * Read this alongside `supabase/migrations/0009_services_economy.sql`. The two
 * files describe the same boundary from opposite sides, and the rule they share
 * is worth stating plainly here because it is easy to erode later:
 *
 *   THIS MODULE NEVER COMPUTES A SCORE, A STREAK OR A COIN AMOUNT.
 *
 * It sends choices and it renders answers. Every number that turns into money
 * is decided by a security-definer function in Postgres, because coins convert
 * to real value and anything the browser can calculate, the browser can lie
 * about. The previous CBT engine multiplied a client-side score by two and
 * wrote it to the database; that is a free-airtime button.
 *
 * The consequence, which shapes every function below: results come back FROM
 * the server after an action, rather than being predicted before it.
 */

import { select, rpc, currentUser } from '../core/supabase.js';

/* ------------------------------------------------------------- the user -- */

/**
 * Coins, streak, and whether today is already marked — one round trip.
 *
 * Also returns the swap thresholds, so the UI shows the same numbers the
 * server will enforce rather than a copy that can drift out of step with it.
 * Signed-out callers get a coherent zeroed shape instead of an error, because
 * the services home screen is browsable without an account.
 */
export async function summary() {
  try {
    return await rpc('services_summary');
  } catch {
    return { signedIn: false, coins: 0, streak: 0, checkedInToday: false, canSwap: false };
  }
}

/** Mark attendance for today. Idempotent server-side — a double tap is safe. */
export const checkIn = () => rpc('check_in');

/* ----------------------------------------------------------- challenges -- */

const CHALLENGE_COLUMNS =
  'id,kind,slug,title,subtitle,opens_at,closes_at,duration_mins,'
  + 'resolution,winning_option_id,resolved_at,coin_award';

/**
 * Everything open right now, newest deadline first.
 *
 * Note what is NOT in the column list: `entry_code`, and for questions
 * `correct_index`. Those are not omitted by politeness — the database revokes
 * them from the anon and authenticated roles outright, so asking for them
 * fails rather than leaking.
 */
export async function openChallenges() {
  const now = new Date().toISOString();

  try {
    return await select('challenges', {
      select: CHALLENGE_COLUMNS,
      filters: [`closes_at=gt.${now}`, `opens_at=lte.${now}`],
      order: 'closes_at.asc',
      limit: 20,
    });
  } catch {
    // A challenge board that fails to load must never take the tools with it.
    return [];
  }
}

/* ---------------------------------------------------------------- polls -- */

/**
 * Live tallies for a poll.
 *
 * Returns counts only, never `poll_votes` rows — how the campus voted is
 * public, who voted which way is not.
 */
export async function pollTallies(challengeId) {
  try {
    return await rpc('poll_tallies', { p_challenge: challengeId });
  } catch {
    return [];
  }
}

/** The option this user already backed, or null. */
export async function myVote(challengeId) {
  if (!currentUser()) return null;

  try {
    const [row] = await select('poll_votes', {
      select: 'option_id,created_at',
      filters: [`challenge_id=eq.${challengeId}`],
      limit: 1,
    });
    return row ?? null;
  } catch {
    return null;
  }
}

/** Back a candidate. Final — the server refuses a second vote outright. */
export const castVote = (challengeId, optionId) =>
  rpc('cast_vote', { p_challenge: challengeId, p_option: optionId });

/* ------------------------------------------------------------------ CBT -- */

/**
 * Verify the code of the day and open an attempt.
 *
 * Until this succeeds the questions are not readable at all: the row-level
 * policy on `challenge_questions` requires an unsubmitted attempt to exist.
 * So the code is not a UI gate that a determined reader can walk around.
 */
export const startAttempt = (challengeId, code) =>
  rpc('start_attempt', { p_challenge: challengeId, p_code: code });

/** The paper, without the answers. */
export async function questions(challengeId) {
  return select('challenge_questions', {
    select: 'id,idx,prompt,options',
    filters: [`challenge_id=eq.${challengeId}`],
    order: 'idx.asc',
  });
}

/**
 * Submit choices and receive a verdict.
 *
 * @param {{question_id: string, choice: number}[]} responses
 * @returns {Promise<{score, total, percentage, coins, balance}>}
 */
export const submitQuiz = (challengeId, responses) =>
  rpc('submit_quiz', { p_challenge: challengeId, p_responses: responses });

/** The answer key — released only once the paper is in. */
export const attemptReview = (challengeId) =>
  rpc('attempt_review', { p_challenge: challengeId });

/** A finished attempt, if there is one. Drives "Done" and "See your result". */
export async function myAttempt(challengeId) {
  if (!currentUser()) return null;

  try {
    const [row] = await select('quiz_attempts', {
      select: 'id,submitted_at,score,total,percentage,coins_awarded',
      filters: [`challenge_id=eq.${challengeId}`],
      limit: 1,
    });
    return row ?? null;
  } catch {
    return null;
  }
}

/* ----------------------------------------------------------- redemption -- */

/**
 * Ask to swap coins for cash.
 *
 * The streak and balance gates are re-checked inside the transaction that
 * debits, so hiding the button is a courtesy to the user and not the control.
 */
export const requestSwap = (coins, destination) =>
  rpc('request_redemption', { p_coins: coins, p_destination: destination });

export async function myRedemptions() {
  if (!currentUser()) return [];

  try {
    return await select('coin_redemptions', {
      select: 'id,coins,naira_value,destination,status,created_at,settled_at',
      order: 'created_at.desc',
      limit: 10,
    });
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------ referrals -- */

/** Your code, how many you have invited, and how many actually stuck. */
export async function referralStatus() {
  try {
    return await rpc('referral_status');
  } catch {
    return { signedIn: false, minStreak: 3 };
  }
}

/**
 * Record who invited you.
 *
 * Called once after a first sign-in with the code from an invite link. Returns
 * `{ok:false, reason}` rather than throwing for the ordinary refusals — an
 * already-claimed or self-referral is a normal outcome, not an error.
 */
export const claimReferral = (code) => rpc('claim_referral', { p_code: code });

/* --------------------------------------------------------------- shared -- */

/** Seconds left, for the live countdown on an open challenge. */
export function secondsLeft(iso) {
  return Math.max(0, Math.floor((Date.parse(iso) - Date.now()) / 1000));
}

/** "2d 4h", "3h 12m", "9m 40s" — the largest two units that still matter. */
export function countdown(seconds) {
  if (seconds <= 0) return 'closed';

  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;

  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}
