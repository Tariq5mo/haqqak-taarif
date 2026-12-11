import { INestApplication, Logger } from '@nestjs/common';
import * as express from 'express';
import * as fs from 'fs';
import * as path from 'path';

function resolveWebDistDir(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'web/dist'),
    path.resolve(process.cwd(), '../web/dist'),
    path.resolve(__dirname, '../../../web/dist'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'index.html'))) {
      return candidate;
    }
  }
  return null;
}

export function setupSpaHosting(app: INestApplication): void {
  const logger = new Logger('SpaHosting');
  const distDir = resolveWebDistDir();
  if (!distDir) {
    logger.log('web/dist not found; serving API routes only.');
    return;
  }

  const expressApp = app.getHttpAdapter().getInstance() as express.Express;
  const indexHtmlPath = path.join(distDir, 'index.html');

  expressApp.use(
    express.static(distDir, {
      index: false,
      maxAge: '1d',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }),
  );

  expressApp.use((req, res, next) => {
    if (
      (req.method !== 'GET' && req.method !== 'HEAD') ||
      req.path === '/health' ||
      req.path.startsWith('/api/') ||
      req.path === '/api'
    ) {
      return next();
    }
    return res.sendFile(indexHtmlPath);
  });

  logger.log(`Serving React SPA from ${distDir}`);
}
