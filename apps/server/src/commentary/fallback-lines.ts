import type { CommentaryFacts } from '../game/commentary.js';

/**
 * Ready-made lines for when the AI is off, slow, or wrote something the filter
 * stopped: the host always says something. Worded to fit anyone (names don't
 * tell us who is a he or a she).
 */
const ROUND_END: readonly ((n: Names) => string)[] = [
  (n) => `${n.leader} بالصدارة 🚀 بس لسّا في جولات، وكلشي بيتغيّر!`,
  (n) => `الصدارة هلّق لـ ${n.leader} 👑 مين رح يقلب الطاولة؟`,
  (n) => `يا سلام عالجولة! ${n.leader} قدّام، والباقيين عم يحموا 🔥`,
  (n) => `الجولة الجاية إلك يا ${n.last} 💪 والصدارة مش مضمونة لحدا!`,
];

/** After the last round, just before the winner is crowned. */
const LAST_ROUND: readonly ((n: Names) => string)[] = [
  (n) => `آخر جولة خلصت! 🥁 الصدارة لـ ${n.leader}… خلّونا نشوف مين البطل`,
  (n) => `يا جماعة شو هالجولة! 🔥 ${n.leader} بالمقدّمة، وهلّق اللحظة الحاسمة`,
];

const GAME_OVER: readonly ((n: Names) => string)[] = [
  (n) => `مبروك يا ${n.leader}! 👑 بطولة السهرة إلك، وشكراً للكل على هالسهرة الحلوة`,
  (n) => `خلصت السهرة! 🎉 البطولة لـ ${n.leader}، ومنتلاقى بسهرة جاية`,
];

interface Names {
  /** Everyone tied for first, joined: "سامي وليلى". */
  leader: string;
  /** Someone in last place. */
  last: string;
}

/** `pick` chooses among the lines (any integer; the caller rolls it). */
export function fallbackLine(facts: CommentaryFacts, pick: number): string {
  const { standings } = facts;
  const leaders = standings.filter((s) => s.rank === 1).map((s) => s.name);
  const names: Names = {
    leader: leaders.join(' و') || 'الكل',
    last: standings.at(-1)?.name ?? 'الكل',
  };
  let lines = ROUND_END;
  if (facts.moment === 'GAME_OVER') lines = GAME_OVER;
  else if (facts.round === facts.totalRounds) lines = LAST_ROUND;
  // "Next round is yours, {last}" needs someone actually behind.
  else if (leaders.length === standings.length) lines = ROUND_END.slice(0, 3);
  return lines[Math.abs(pick) % lines.length]!(names);
}
