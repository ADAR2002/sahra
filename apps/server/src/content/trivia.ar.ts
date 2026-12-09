import type { TriviaCard, TriviaPack } from '../game/content.js';
import { MORE_CARDS } from './trivia.more.ar.js';

/**
 * "مين الكذّاب" questions until (and whenever) the AI has none ready.
 *
 * Rules for every card: a strange-but-TRUE fact that is widely documented
 * (encyclopedias, science sites), not a myth that "everybody knows". Short
 * answer, one "___". Decoys must sound just as plausible as the truth.
 * Nothing about politics, religion, war or real living people.
 *
 * `alternates` lists other ways a player might type the real answer, so the
 * server can refuse it as a "fake".
 */
type Card = Omit<TriviaCard, 'id'>;

const CARDS: Card[] = [
  {
    question: 'الأخطبوط عندو ___ قلوب',
    answer: '3',
    alternates: ['تلاتة', 'ثلاثة', 'تلات', 'ثلاث'],
    decoys: ['2', '5', '8'],
  },
  {
    question: 'لون دم الأخطبوط ___',
    answer: 'أزرق',
    alternates: ['ازرق', 'زرقا'],
    decoys: ['أخضر', 'أصفر', 'شفاف'],
  },
  {
    question: 'علمياً، الموز بينحسب من نوع ___',
    answer: 'التوت',
    alternates: ['توت', 'berry'],
    decoys: ['الأعشاب', 'الخضرة', 'الحمضيات'],
  },
  {
    question: 'الفستق العبيد علمياً مش من المكسرات، هو من عيلة ___',
    answer: 'البقوليات',
    alternates: ['بقوليات', 'القرنيات', 'الحمص والفول'],
    decoys: ['الحبوب', 'البذور الزيتية', 'الجذور'],
  },
  {
    question: 'الجزر بالأصل، قبل مئات السنين، كان لونو ___',
    answer: 'بنفسجي',
    alternates: ['موف', 'ليلكي', 'بنفسجي غامق'],
    decoys: ['أخضر', 'أزرق', 'زهري'],
  },
  {
    question: 'حبة الأناناس بتاخد حوالي ___ لتكبر وتستوي',
    answer: 'سنتين',
    alternates: ['سنتان', 'عامين', '2 سنين', '18 شهر', 'سنة ونص'],
    decoys: ['3 شهور', '6 شهور', '5 سنين'],
  },
  {
    question: 'حبة الفريز الوحدة عليها حوالي ___ بزرة',
    answer: '200',
    alternates: ['ميتين', 'مئتين', 'مية وخمسين لميتين'],
    decoys: ['20', '50', '1000'],
  },
  {
    question: 'لون لسان الزرافة ___',
    answer: 'أزرق غامق',
    alternates: ['ازرق', 'بنفسجي', 'كحلي', 'أسود مزرق'],
    decoys: ['أحمر فاتح', 'أصفر', 'مرقّط'],
  },
  {
    question: 'جلد الدب القطبي تحت الفرو لونو ___',
    answer: 'أسود',
    alternates: ['اسود'],
    decoys: ['أبيض', 'زهري', 'رمادي فاتح'],
  },
  {
    question: 'معدة البقرة مقسومة لـ ___ أقسام',
    answer: '4',
    alternates: ['أربعة', 'اربعة', 'أربع', 'اربع'],
    decoys: ['2', '3', '6'],
  },
  {
    question: 'عين النعامة أكبر من ___',
    answer: 'دماغها',
    alternates: ['مخها', 'المخ', 'الدماغ', 'عقلها'],
    decoys: ['منقارها', 'قلبها', 'بيضتها'],
  },
  {
    question: 'نجمة البحر ما عندها ___',
    answer: 'دماغ',
    alternates: ['مخ', 'عقل'],
    decoys: ['تم', 'عيون', 'جلد'],
  },
  {
    question: 'الفراشة بتدوق طعم الأكل بـ ___',
    answer: 'إجريها',
    alternates: ['رجليها', 'أرجلها', 'ارجلها', 'اجريها', 'أقدامها'],
    decoys: ['جناحاتها', 'دنبها', 'عيونها'],
  },
  {
    question: 'القطط ما فيها تدوق الطعم ___',
    answer: 'الحلو',
    alternates: ['حلو', 'السكري', 'السكر'],
    decoys: ['المالح', 'الحامض', 'المر'],
  },
  {
    question: 'قلب القريدس موجود بـ ___',
    answer: 'راسو',
    alternates: ['الراس', 'الرأس', 'رأسه', 'راسه'],
    decoys: ['دنبو', 'ضهرو', 'إجريه'],
  },
  {
    question: 'بؤبؤ عين الماعز شكلو ___',
    answer: 'مستطيل',
    alternates: ['مستطيلي', 'خط عرضي', 'أفقي'],
    decoys: ['مدوّر', 'مثلث', 'نجمة'],
  },
  {
    question: 'الكنغر ما بيقدر يمشي لـ ___',
    answer: 'ورا',
    alternates: ['الوراء', 'الخلف', 'لورا'],
    decoys: ['تحت المي', 'فوق التلج', 'بالعتمة'],
  },
  {
    question: 'الفيل من الحيوانات القليلة اللي ما فيها ___',
    answer: 'تنط',
    alternates: ['تقفز', 'نط', 'قفز', 'تنطنط'],
    decoys: ['تسبح', 'تنام واقفة', 'تمشي لورا'],
  },
  {
    question: 'ثعالب البحر وهي نايمة بتمسك ___',
    answer: 'إيدين بعض',
    alternates: ['ايدين بعض', 'ايد بعض', 'إيد بعض', 'أيدي بعض'],
    decoys: ['صخرة', 'دنب بعض', 'سمكة'],
  },
  {
    question: 'الكوالا عندو ___ بتشبه تبع البشر لدرجة ممكن تلخبط المحققين',
    answer: 'بصمات أصابع',
    alternates: ['بصمات', 'بصمة', 'بصمات الأصابع'],
    decoys: ['أسنان', 'ضحكة', 'عيون'],
  },
  {
    question: 'طيور الفلامنغو لونها زهري بسبب ___',
    answer: 'أكلها',
    alternates: ['الأكل', 'القريدس', 'الطحالب', 'اللي بتاكلو'],
    decoys: ['الشمس', 'جيناتها', 'المي المالحة'],
  },
  {
    question: 'أسماك القرش موجودة على الأرض من قبل ___',
    answer: 'الشجر',
    alternates: ['الأشجار', 'اشجار', 'شجر'],
    decoys: ['السمك العادي', 'البكتيريا', 'الطحالب'],
  },
  {
    question: 'الحلزون عندو بتمّو آلاف ___',
    answer: 'الأسنان',
    alternates: ['أسنان', 'سنان', 'اسنان', 'السنان'],
    decoys: ['العيون', 'القلوب', 'الإجرين'],
  },
  {
    question: 'على كوكب الزهرة، اليوم أطول من ___',
    answer: 'السنة',
    alternates: ['سنة', 'سنته', 'السنة تبعو'],
    decoys: ['قرن كامل', 'عشر سنين', 'سنة المريخ'],
  },
  {
    question: 'كوكب زحل لو حطّيناه بمي كافية ___',
    answer: 'بيطوف',
    alternates: ['بيعوم', 'يطفو', 'بيطفو', 'ما بيغرق'],
    decoys: ['بيدوب', 'بيغلي المي', 'بينفجر'],
  },
  {
    question: 'ضو الشمس بياخد حوالي ___ ليوصل للأرض',
    answer: '8 دقايق',
    alternates: ['8 دقائق', 'تمن دقايق', 'ثمان دقائق', 'تماني دقايق', '8'],
    decoys: ['ثانية وحدة', 'ساعة', 'يوم كامل'],
  },
  {
    question: 'البرق أسخن من سطح الشمس بحوالي ___ مرات',
    answer: '5',
    alternates: ['خمس', 'خمسة', 'خمس مرات'],
    decoys: ['2', '100', '1000'],
  },
  {
    question: 'برج إيفل بيطول بالصيف حوالي ___ بسبب الحر',
    answer: '15 سانتي',
    alternates: ['15', '15 سم', '15 سنتيمتر', 'خمستعش سانتي'],
    decoys: ['متر', '2 مليمتر', '3 متر'],
  },
  {
    question: 'جامعة أكسفورد أقدم من حضارة ___',
    answer: 'الأزتيك',
    alternates: ['ازتيك', 'الازتك', 'الأزتك'],
    decoys: ['الفايكنغ', 'المايا', 'الرومان'],
  },
  {
    question: 'الحصان ما بيقدر ___',
    answer: 'يستفرغ',
    alternates: ['يتقيأ', 'يرجّع', 'يرجع', 'يطرش'],
    decoys: ['ينام واقف', 'يسبح', 'يمشي لورا'],
  },
];

export const SYRIAN_TRIVIA_PACK: TriviaPack = {
  id: 'syrian-trivia-v1',
  title: 'مين الكذّاب: الحزمة الأساسية',
  source: 'static',
  // The originals keep t01…t30; the Phase 9 cards follow as t31….
  questions: [...CARDS, ...MORE_CARDS].map((card, i) => ({
    id: `t${String(i + 1).padStart(2, '0')}`,
    ...card,
  })),
};
