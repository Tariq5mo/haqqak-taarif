import { SetMetadata } from '@nestjs/common';

export const LOGIN_THROTTLE_KEY = 'login_throttle';
export const LoginThrottle = () => SetMetadata(LOGIN_THROTTLE_KEY, true);
