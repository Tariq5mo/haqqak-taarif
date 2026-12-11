import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { loadAndValidateEnv } from './config/env';
import { setupSpaHosting } from './spa.setup';

async function bootstrap(): Promise<void> {
  // Fail-fast env validation before initializing NestJS
  loadAndValidateEnv();

  const app = await NestFactory.create(AppModule, { bodyParser: false });
  const env = configureApp(app);

  app.enableShutdownHooks();
  await app.init();
  setupSpaHosting(app);
  await app.listen(env.port, '0.0.0.0');

  const logger = new Logger('Bootstrap');
  logger.log(`Haqqak Ta'arif API listening on port ${env.port}`);
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
