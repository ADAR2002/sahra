import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { ModerationService } from '../moderation/moderation.service.js';
import { ContentService } from './content.service.js';
import { PackGenerator } from './pack-generator.js';
import { PackStore } from './pack-store.js';
import { TriviaGenerator } from './trivia-generator.js';

/** Prompt packs (AI-written or static) and the moderation that guards them. */
@Module({
  imports: [AiModule],
  providers: [PackStore, PackGenerator, TriviaGenerator, ModerationService, ContentService],
  exports: [ContentService, ModerationService, PackStore],
})
export class ContentModule {}
