import type { AckErrorCode } from '@sahra/shared';

/** The server sends stable codes; the UI owns the (Syrian Arabic) wording. */
const MESSAGES: Record<AckErrorCode, string> = {
  ROOM_NOT_FOUND: 'ما في غرفة بهالكود. تأكّد منه وجرّب كمان مرّة',
  ROOM_FULL: 'الغرفة مليانة، ما بقى في محل',
  NAME_TAKEN: 'هالاسم مأخود، نقّي اسم تاني',
  GAME_ALREADY_STARTED: 'اللعبة بلّشت، استنّى الجولة الجاية',
  NOT_ENOUGH_PLAYERS: 'ما في لاعبين متصلين كفاية لهاللعبة',
  NOT_ALLOWED: 'ما فيك تعمل هالشي',
  NOT_IN_ROOM: 'إنت مو بغرفة هلق',
  ALREADY_IN_ROOM: 'إنت أصلاً جوّا غرفة',
  INVALID_SESSION: 'انتهت جلستك، فوت من جديد',
  VALIDATION_ERROR: 'في شي غلط بالمعلومات، تأكّد منها',
  INTERNAL_ERROR: 'صار في مشكلة، جرّب كمان مرّة',
  WRONG_PHASE: 'خلص الوقت لهالشي 😅',
  ALREADY_SUBMITTED: 'بعتّ قبل، ما فيك تغيّر',
  ANSWER_BLOCKED: 'جرّب جواب ألطف 🙏 في عيلة عم تتفرّج',
  ANSWER_IS_TRUE: 'هاد الجواب الصح! 😅 اكتب كذبة',
  FACT_INVALID: 'الجزء المخفي لازم يكون مكتوب بالجملة، وما يكون كل الجملة',
  CHARACTER_TAKEN: 'في حدا أخد هالشخصية قبلك 😅 اختار غيرها',
};

export const errorMessage = (code: AckErrorCode): string => MESSAGES[code];
