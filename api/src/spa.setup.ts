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

  expressApp.get('*', (req, res, next) => {
    if (req.path === '/health' || req.path.startsWith('/api/')) {
      return next();
    }
    return res.sendFile(path.join(distDir, 'index.html'));
  });

  logger.log(`Serving React SPA from ${distDir}`);
}
