import { INestApplication, ValidationPipe } from '@nestjs/common';
import { csrfGuardMiddleware } from './auth/session-cookie';

/** Shared bootstrap configuration (used by main.ts and e2e tests). */
export function setupApp(app: INestApplication) {
  app.use(csrfGuardMiddleware);
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
}
