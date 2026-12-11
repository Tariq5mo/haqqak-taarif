import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { Response } from 'express';
import { SkipThrottle } from '../../common/decorators/auth-rate.decorators';
import { DbService } from '../../database/db.service';
import { RedisService } from '../../redis/redis.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly db: DbService,
    private readonly redis: RedisService,
  ) {}

  @Get()
  @SkipThrottle()
  async check(@Res({ passthrough: true }) res: Response) {
    const [dbUp, redisUp] = await Promise.all([
      this.db.ping(),
      this.redis.ping(),
    ]);

    if (!dbUp) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE);
    } else {
      res.status(HttpStatus.OK);
    }

    return {
      status: dbUp && redisUp ? 'ok' : 'degraded',
      db: dbUp ? 'up' : 'down',
      redis: redisUp ? 'up' : 'down',
      timestamp: new Date().toISOString(),
    };
  }
}
