import type { MafiaRole } from '@sahra/shared';
import {
  type CommentaryFacts,
  isMafiaFacts,
  type MafiaFacts,
  type PartyFacts,
} from '../game/commentary.js';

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
  return isMafiaFacts(facts) ? mafiaLine(facts, pick) : partyLine(facts, pick);
}

function partyLine(facts: PartyFacts, pick: number): string {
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

// ── «مافيا الحارة» ──────────────────────────────────────────────────────────

/** "X طلع {role}": how a role is said once it is revealed. */
const ROLE_AS: Record<MafiaRole, string> = {
  MAFIA: 'من المافيا 😈',
  DOCTOR: 'دكتور الحارة 🩺',
  DETECTIVE: 'المحقق 🕵️',
  VILLAGER: 'من أهل الحارة',
};

type MafiaLine = (f: MafiaFacts, out: string, role: string) => string;

const KILLED: readonly MafiaLine[] = [
  (_, out, role) => `طلع الصبح عالحارة… و${out} ما عاد معنا 💀 طلع ${role}`,
  (_, out, role) => `ليلة سودا! المافيا وصلت لـ ${out}، وطلع ${role}. مين التالي؟`,
];
const SAVED: readonly MafiaLine[] = [
  () => `المافيا ضربت بالليل، بس الدكتور لحّق 🩺 الكل سالم… لهلّق`,
  () => `يا لطيف! كانت رح تروح علينا، بس الدكتور كان صاحي 💪`,
];
const NO_KILL: readonly MafiaLine[] = [
  () => `ليلة هادية… ما حدا مات 🤫 بس المافيا لسّا بيناتنا`,
  () => `الحارة نامت وفاقت كاملة! بس لا تطمّنوا كتير 👀`,
];
const OUT_MAFIA: readonly MafiaLine[] = [
  (_, out) => `برافو يا حارة! 🎯 ${out} طلع من المافيا`,
  (f, out) =>
    f.mafiaLeft > 0
      ? `مسكناه! ${out} من المافيا 😈 بس في لسّا ${f.mafiaLeft} بيناتنا`
      : `مسكناه! ${out} من المافيا 😈`,
];
const OUT_TOWN: readonly MafiaLine[] = [
  (_, out, role) => `يا خسارة… ${out} طلع ${role}، والمافيا عم تضحك بعبّها 😏`,
  (_, out, role) => `ظلمنا ${out}! طلع ${role} 😬 ركّزوا أكتر بكرا`,
];
const NOBODY_OUT: readonly MafiaLine[] = [
  () => `ما اتفقتوا على حدا… والمافيا مبسوطة 😏`,
  () => `ولا حدا طلع اليوم! الليل جايي، دير بالكن 🌙`,
];
const TOWN_WINS: readonly MafiaLine[] = [
  (f) => `الحارة نضفت! 🎉 المافيا كانت: ${f.mafia.join(' و')}`,
  (f) => `ربحت الحارة! 👏 ${f.mafia.join(' و')} انكشفوا بالآخر`,
];
const MAFIA_WINS: readonly MafiaLine[] = [
  (f) => `المافيا ربحت 😈 ${f.mafia.join(' و')} ضحكوا عالكل!`,
  (f) => `الحارة صارت للمافيا! ${f.mafia.join(' و')}… مين كان شاكك؟ 🕶️`,
];

function mafiaLine(f: MafiaFacts, pick: number): string {
  const out = f.out?.name ?? '';
  const role = f.out ? ROLE_AS[f.out.role] : '';
  let lines: readonly MafiaLine[];
  switch (f.moment) {
    case 'MAFIA_DAWN':
      lines = f.outcome === 'KILLED' ? KILLED : f.outcome === 'SAVED' ? SAVED : NO_KILL;
      break;
    case 'MAFIA_VERDICT':
      lines = !f.out ? NOBODY_OUT : f.out.role === 'MAFIA' ? OUT_MAFIA : OUT_TOWN;
      break;
    case 'MAFIA_OVER':
      lines = f.winner === 'MAFIA' ? MAFIA_WINS : TOWN_WINS;
      break;
  }
  return lines[Math.abs(pick) % lines.length]!(f, out, role);
}
