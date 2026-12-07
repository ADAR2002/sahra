import { Injectable } from '@nestjs/common';
import type { PromptPack } from '../game/content.js';
import { SYRIAN_STARTER_PACK } from './prompts.ar.js';

/**
 * Where prompt packs come from. A static pack for now; in Phase 3 this becomes
 * "AI-generated themed packs, cached", without the game or the gateway changing.
 */
@Injectable()
export class ContentService {
  getPack(): PromptPack {
    return SYRIAN_STARTER_PACK;
  }
}
