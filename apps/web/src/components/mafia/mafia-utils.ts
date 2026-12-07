import type { MafiaRole, MafiaTeam, NightAction, PlayerView, RoomView } from '@sahra/shared';

/** How each role looks and reads, everywhere in the UI. */
export const ROLES: Record<
  MafiaRole,
  { emoji: string; name: string; goal: string; card: string; text: string }
> = {
  MAFIA: {
    emoji: '😈',
    name: 'مافيا',
    goal: 'كل ليلة بتختاروا مين يطلع من الحارة. لا تنكشفوا بالنهار!',
    card: 'bg-rose-950 ring-rose-500',
    text: 'text-rose-300',
  },
  DOCTOR: {
    emoji: '🩺',
    name: 'دكتور الحارة',
    goal: 'كل ليلة بتحمي حدا (حتى حالك)، بس مش نفس الشخص ليلتين ورا بعض.',
    card: 'bg-emerald-950 ring-emerald-500',
    text: 'text-emerald-300',
  },
  DETECTIVE: {
    emoji: '🕵️',
    name: 'المحقق',
    goal: 'كل ليلة بتسأل عن حدا، وبتعرف إذا من المافيا. بس دير بالك تفضح حالك!',
    card: 'bg-sky-950 ring-sky-500',
    text: 'text-sky-300',
  },
  VILLAGER: {
    emoji: '🏠',
    name: 'من أهل الحارة',
    goal: 'ما عندك سلاح غير لسانك: اكشف المافيا بالنقاش والتصويت.',
    card: 'bg-indigo-900 ring-indigo-400',
    text: 'text-indigo-200',
  },
};

export const TEAMS: Record<MafiaTeam, { emoji: string; name: string }> = {
  MAFIA: { emoji: '😈', name: 'المافيا' },
  TOWN: { emoji: '🏘️', name: 'أهل الحارة' },
};

/** What the night screen asks, per action. */
export const NIGHT_PROMPT: Record<NightAction, string> = {
  KILL: 'مين بدكن تطلّعوا الليلة؟',
  SAVE: 'مين بدك تحمي الليلة؟',
  CHECK: 'عن مين بدك تسأل؟',
  GUESS: 'مين بتشكّ إنو مافيا؟',
};

/** "2 مافيا · دكتور · محقق · 3 من أهل الحارة" */
export function roleCountsText(counts: Record<MafiaRole, number>): string {
  return (['MAFIA', 'DOCTOR', 'DETECTIVE', 'VILLAGER'] as const)
    .filter((role) => counts[role] > 0)
    .map((role) =>
      counts[role] === 1 && role !== 'VILLAGER'
        ? ROLES[role].name
        : `${counts[role]} ${role === 'MAFIA' ? 'مافيا' : ROLES[role].name}`,
    )
    .join(' · ');
}

export function playersById(room: RoomView): (id: string) => PlayerView | undefined {
  return (id) => room.players.find((p) => p.id === id);
}
