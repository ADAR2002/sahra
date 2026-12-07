import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { ContentModule } from '../content/content.module.js';
import { CommentaryService } from './commentary.service.js';

/** «الحكواتي», the AI host's lines between rounds. */
@Module({
  // ContentModule exports the ModerationService (the word filter).
  imports: [AiModule, ContentModule],
  providers: [CommentaryService],
  exports: [CommentaryService],
})
export class CommentaryModule {}
