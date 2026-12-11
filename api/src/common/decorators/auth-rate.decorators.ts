import { SetMetadata } from '@nestjs/common';

export const ROLES_METADATA_KEY = 'roles';
export type AllowedRole = 'OFFICER' | 'ADMIN' | 'AUDITOR';

export const Roles = (...roles: AllowedRole[]) => SetMetadata(ROLES_METADATA_KEY, roles);

export const SKIP_THROTTLE_KEY = 'skip_throttle';
export const SkipThrottle = () => SetMetadata(SKIP_THROTTLE_KEY, true);

export interface RateLimitPolicyOptions {
  limit: number;
  windowSeconds: number;
  scope: 'ip' | 'default';
}

export const RATE_LIMIT_POLICY_KEY = 'rate_limit_policy';
export const RateLimitPolicy = (options: RateLimitPolicyOptions) =>
  SetMetadata(RATE_LIMIT_POLICY_KEY, options);
