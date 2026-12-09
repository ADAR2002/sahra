import type { PackSource, TriviaCategory } from '@sahra/shared';

/** The blank in a prompt, styled specially on screen: "اللي بدو يزوّر ___". */
export const BLANK = '___';

export interface PromptCard {
  id: string;
  text: string;
}

/** A themed set of prompts: written by the AI and cached, or the built-in static pack. */
export interface PromptPack {
  id: string;
  title: string;
  /** A ThemeId from @sahra/shared. */
  theme: string;
  source: PackSource;
  prompts: PromptCard[];
}

/**
 * One "مين الكذّاب" question: a strange-but-true fact with its answer blanked.
 * Players write fakes; the real answer hides among them.
 */
export interface TriviaCard {
  id: string;
  /** Contains one BLANK where the answer goes. */
  question: string;
  answer: string;
  /** Other spellings that count as the real answer ("3", "تلاتة"), so nobody can submit the truth as a fake. */
  alternates: string[];
  /** Convincing fakes written ahead of time. One joins the options as the AI's lie. */
  decoys: string[];
  /** Built-in questions only: lets a player pick what the next question is about. */
  category?: TriviaCategory;
}

export interface TriviaPack {
  id: string;
  title: string;
  source: PackSource;
  questions: TriviaCard[];
}
