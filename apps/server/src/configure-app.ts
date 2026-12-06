import type { INestApplication } from '@nestjs/common';

/**
 * App-wide setup shared by main.ts and the integration tests, so tests run
 * against exactly the same HTTP/socket setup as production.
 */
export function configureApp(app: INestApplication): INestApplication {
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  return app;
}
