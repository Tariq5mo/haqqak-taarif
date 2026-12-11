import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { loadAndValidateEnv } from './config/env';

async function bootstrap(): Promise<void> {
  // Fail-fast env validation before initializing NestJS
  loadAndValidateEnv();

  const app = await NestFactory.create(AppModule, { bodyParser: false });
  const env = configureApp(app);

  app.enableShutdownHooks();
  await app.listen(3000);

  const logger = new Logger('Bootstrap');
  logger.log(`Haqqak Ta'arif API listening on http://localhost:${env.port}`);
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
