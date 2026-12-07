import type { PackSource } from '@sahra/shared';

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
