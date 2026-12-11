import { Global, Module } from '@nestjs/common';
import { EnvConfig, loadAndValidateEnv } from './env';

export const ENV_CONFIG = 'ENV_CONFIG';

@Global()
@Module({
  providers: [
    {
      provide: ENV_CONFIG,
      useFactory: (): EnvConfig => loadAndValidateEnv(),
    },
  ],
  exports: [ENV_CONFIG],
})
export class AppConfigModule {}
