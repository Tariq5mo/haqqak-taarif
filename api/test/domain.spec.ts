import { Controller, Get } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { SkipThrottle } from '../src/common/decorators/auth-rate.decorators';
import { AppException } from '../src/common/errors/app-error';
import { canonicalJson } from '../src/common/utils/canonical-json.util';
import { normalizeBadgeNumber, normalizePlate } from '../src/common/utils/plate.util';
import { ENV_CONFIG } from '../src/config/config.module';
import { EnvConfig, loadAndValidateEnv } from '../src/config/env';
import { configureApp } from '../src/app.setup';
import { AuditService } from '../src/modules/audit/audit.service';
import { AuthController } from '../src/modules/auth/auth.controller';
import { AuthService } from '../src/modules/auth/auth.service';
import { CsrfGuard } from '../src/modules/auth/csrf.guard';
import { RateLimitGuard } from '../src/modules/auth/rate-limit.guard';
import { RateLimiterService } from '../src/modules/auth/rate-limiter.service';
import { RolesGuard } from '../src/modules/auth/roles.guard';
import { SessionAuthGuard } from '../src/modules/auth/session-auth.guard';
import { OfficerController } from '../src/modules/officer/officer.controller';
import { OfficerService } from '../src/modules/officer/officer.service';
import { ReceiptCryptoService } from '../src/modules/receipts/receipt-crypto.service';
import { ViolationPolicy } from '../src/modules/violations/violation.policy';
import { RedisService } from '../src/redis/redis.service';

@Controller('health')
class TestHealthController {
  @Get()
  @SkipThrottle()
  check() {
    return { status: 'ok', db: 'up', redis: 'down', timestamp: new Date().toISOString() };
  }
}

const TEST_ENV: EnvConfig = {
  port: 3000,
  databaseUrl: 'postgresql://postgres:postgres@localhost:5432/haqqak_taarif',
  redisUrl: 'redis://localhost:6379',
  receiptSigningSecret: 'test-secret-key-at-least-32-characters-long-1234',
  allowedOrigins: ['http://localhost:5173'],
  frontendBaseUrl: 'http://localhost:5173',
  paymentSimulatorEnabled: true,
};

describe('Domain Policies, Crypto, Env, and Security Layer', () => {
  describe('normalizePlate & normalizeBadgeNumber', () => {
    it('normalizes Arabic-Indic digits, whitespace, punctuation, and Latin case', () => {
      expect(normalizePlate(' خ٣-٤٨٢٩١ ')).toBe('خ3-48291');
      expect(normalizePlate('  ab  12--34!!  ')).toBe('AB 12-34');
      expect(normalizePlate('خ٥.٩٩٠١٢')).toBe('خ599012');
      expect(normalizePlate('خ5-99012')).toBe('خ5-99012');
      expect(normalizePlate('  --خ4-11220--  ')).toBe('خ4-11220');
    });

    it('normalizes badge numbers consistently', () => {
      expect(normalizeBadgeNumber(' trf-1042 ')).toBe('TRF-1042');
    });
  });

  describe('canonicalJson & Audit Hash Determinism', () => {
    it('produces identical canonical JSON regardless of key insertion order', () => {
      const a = { z: 1, a: { d: 4, b: 2 }, arr: [{ y: 2, x: 1 }] };
      const b = { arr: [{ x: 1, y: 2 }], a: { b: 2, d: 4 }, z: 1 };
      expect(canonicalJson(a)).toBe(canonicalJson(b));
      expect(canonicalJson(a)).toBe('{"a":{"b":2,"d":4},"arr":[{"x":1,"y":2}],"z":1}');
    });

    it('detects tampering when verifying audit chain', async () => {
      const validSeq1Payload = { referenceCode: 'HT-2026-100001', amountSdg: 35000 };
      const entityId = '11111111-1111-4111-8111-111111111111';
      const prev0 = '0'.repeat(64);
      const { createHash } = await import('crypto');
      const hash1 = createHash('sha256')
        .update(`1|VIOLATION_CREATED|${entityId}|${canonicalJson(validSeq1Payload)}|${prev0}`)
        .digest('hex');
      const hash2 = createHash('sha256')
        .update(`2|PAYMENT_SUCCEEDED|${entityId}|${canonicalJson({ paid: true })}|${hash1}`)
        .digest('hex');

      const mockDb = {
        query: jest
          .fn()
          .mockResolvedValueOnce({
            rows: [
              {
                seq: '1',
                event_type: 'VIOLATION_CREATED',
                entity_id: entityId,
                payload: validSeq1Payload,
                prev_hash: prev0,
                current_hash: hash1,
              },
              {
                seq: '2',
                event_type: 'PAYMENT_SUCCEEDED',
                entity_id: entityId,
                payload: { paid: true },
                prev_hash: hash1,
                current_hash: hash2,
              },
            ],
          })
          .mockResolvedValueOnce({
            rows: [
              {
                seq: '1',
                event_type: 'VIOLATION_CREATED',
                entity_id: entityId,
                payload: { referenceCode: 'HT-2026-100001', amountSdg: 1000 },
                prev_hash: prev0,
                current_hash: hash1,
              },
              {
                seq: '2',
                event_type: 'PAYMENT_SUCCEEDED',
                entity_id: entityId,
                payload: { paid: true },
                prev_hash: hash1,
                current_hash: hash2,
              },
            ],
          }),
      };

      const auditService = new AuditService(mockDb as never);
      expect(await auditService.verifyAuditChain()).toEqual({
        intact: true,
        checkedCount: 2,
        brokenAtSeq: null,
      });

      expect(await auditService.verifyAuditChain()).toEqual({
        intact: false,
        checkedCount: 2,
        brokenAtSeq: 1,
      });
    });
  });

  describe('ReceiptCryptoService', () => {
    const cryptoService = new ReceiptCryptoService(TEST_ENV);

    it('signs and verifies receipt HMAC-SHA256 using timingSafeEqual and rejects tampering', () => {
      const input = {
        receiptCode: 'RCP-2026-500001',
        violationRef: 'HT-2026-100001',
        plateNumber: 'خ٣-٤٨٢٩١',
        amountSdg: 35000,
        paidAt: new Date('2026-12-11T10:00:00.000Z'),
        validUntil: new Date('2026-12-12T10:00:00.000Z'),
      };

      const sig = cryptoService.signReceipt(input);
      expect(sig).toMatch(/^[a-f0-9]{64}$/);
      expect(cryptoService.verifySignature(input, sig)).toBe(true);
      expect(
        cryptoService.verifySignature({ ...input, plateNumber: 'خ3-48291' }, sig),
      ).toBe(true);

      // Tamper amount or signature
      expect(
        cryptoService.verifySignature({ ...input, amountSdg: 1000 }, sig),
      ).toBe(false);
      expect(cryptoService.verifySignature(input, 'a'.repeat(64))).toBe(false);
      expect(cryptoService.verifySignature(input, 'not-hex')).toBe(false);
    });

    it('computes live grace verdict without caching', () => {
      const validUntil = new Date('2026-12-12T10:00:00.000Z');
      const active = cryptoService.computeLiveVerdict(
        validUntil,
        new Date('2026-12-12T08:30:00.000Z'),
      );
      expect(active).toEqual({ verdict: 'VALID_ACTIVE', remainingMinutes: 90 });

      const expired = cryptoService.computeLiveVerdict(
        validUntil,
        new Date('2026-12-12T10:00:01.000Z'),
      );
      expect(expired).toEqual({ verdict: 'VALID_EXPIRED_GRACE', remainingMinutes: 0 });
    });
  });

  describe('ViolationPolicy.canAmendPlate', () => {
    const now = new Date('2026-12-11T12:00:00.000Z');
    const withinWindow = new Date(now.getTime() - 10 * 60 * 1000);
    const expiredWindow = new Date(now.getTime() - 15 * 60 * 1000 - 1);

    it('enforces UNPAID, ownership, 15m window, and max 1 amendment for OFFICER', () => {
      expect(
        ViolationPolicy.canAmendPlate(
          { id: 'off-1', role: 'OFFICER' },
          { status: 'UNPAID', officerId: 'off-1', amendmentCount: 0, issuedAt: withinWindow },
          now,
        ),
      ).toBe(true);

      // Expired > 15m
      expect(
        ViolationPolicy.canAmendPlate(
          { id: 'off-1', role: 'OFFICER' },
          { status: 'UNPAID', officerId: 'off-1', amendmentCount: 0, issuedAt: expiredWindow },
          now,
        ),
      ).toBe(false);

      // Second amendment blocked for officer
      expect(
        ViolationPolicy.canAmendPlate(
          { id: 'off-1', role: 'OFFICER' },
          { status: 'UNPAID', officerId: 'off-1', amendmentCount: 1, issuedAt: withinWindow },
          now,
        ),
      ).toBe(false);

      // Different officer blocked
      expect(
        ViolationPolicy.canAmendPlate(
          { id: 'off-2', role: 'OFFICER' },
          { status: 'UNPAID', officerId: 'off-1', amendmentCount: 0, issuedAt: withinWindow },
          now,
        ),
      ).toBe(false);
    });

    it('allows ADMIN on any UNPAID violation, denies everyone on PAID or REFERRED_TO_COURT', () => {
      expect(
        ViolationPolicy.canAmendPlate(
          { id: 'adm-1', role: 'ADMIN' },
          { status: 'UNPAID', officerId: 'off-1', amendmentCount: 3, issuedAt: expiredWindow },
          now,
        ),
      ).toBe(true);

      expect(
        ViolationPolicy.canAmendPlate(
          { id: 'adm-1', role: 'ADMIN' },
          { status: 'PAID', officerId: 'off-1', amendmentCount: 0, issuedAt: withinWindow },
          now,
        ),
      ).toBe(false);

      expect(
        ViolationPolicy.canAmendPlate(
          { id: 'aud-1', role: 'AUDITOR' },
          { status: 'UNPAID', officerId: 'off-1', amendmentCount: 0, issuedAt: withinWindow },
          now,
        ),
      ).toBe(false);
    });
  });

  describe('Zod Environment Validation (Fail-Fast)', () => {
    it('fails fast if DATABASE_URL or RECEIPT_SIGNING_SECRET < 32 chars is missing', () => {
      expect(() =>
        loadAndValidateEnv({
          RECEIPT_SIGNING_SECRET: 'short',
        }),
      ).toThrow(/Invalid environment configuration/);

      expect(() =>
        loadAndValidateEnv({
          DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/haqqak_taarif',
          RECEIPT_SIGNING_SECRET: 'too-short-secret',
        }),
      ).toThrow(/RECEIPT_SIGNING_SECRET/);

      const valid = loadAndValidateEnv({
        DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/haqqak_taarif',
        RECEIPT_SIGNING_SECRET: 'a'.repeat(32),
      });
      expect(valid.port).toBe(3000);
      expect(valid.paymentSimulatorEnabled).toBe(true);
      expect(valid.allowedOrigins).toEqual(['http://localhost:5173']);
    });
  });

  describe('RateLimiterService (In-Memory Login Fallback & Redis Fail-Open)', () => {
    it('enforces 5 attempts per badgeNumber using in-memory fallback when Redis is unavailable', async () => {
      const mockRedisDown = {
        incrementWindow: jest.fn().mockResolvedValue({ count: 0, available: false }),
      } as unknown as RedisService;

      const limiter = new RateLimiterService(mockRedisDown);

      for (let i = 0; i < 5; i++) {
        await expect(
          limiter.enforceLoginLimits('127.0.0.1', ' trf-1042 '),
        ).resolves.toBeUndefined();
      }

      await expect(
        limiter.enforceLoginLimits('127.0.0.1', 'TRF-1042'),
      ).rejects.toThrow(AppException);

      // Fail-open for non-login public limits when Redis is down
      await expect(
        limiter.enforceFailOpenLimit('rl:pub:test:127.0.0.1', 15, 60),
      ).resolves.toBeUndefined();
    });
  });

  describe('HTTP ValidationPipe, Error Envelope, and CSRF Guard', () => {
    it('enforces strict whitelist ValidationPipe, unified error envelope, and CSRF header', async () => {
      const mockAuthService = {
        login: jest.fn().mockResolvedValue({
          rawToken: 'raw-token-value',
          expiresAt: new Date(Date.now() + 3600_000),
          user: {
            id: 'u1',
            badgeNumber: 'TRF-1042',
            fullName: 'Officer',
            role: 'OFFICER',
            departmentId: 'd1',
            departmentCode: 'OMDURMAN',
            departmentNameAr: 'قسم مرور أمدرمان',
          },
        }),
        resolveSession: jest.fn().mockResolvedValue({
          id: 'u1',
          badgeNumber: 'TRF-1042',
          fullName: 'Officer',
          role: 'OFFICER',
          departmentId: 'd1',
          departmentCode: 'OMDURMAN',
          departmentNameAr: 'قسم مرور أمدرمان',
          sessionId: 's1',
        }),
      };

      const mockOfficerService = {
        createViolation: jest.fn(),
        getShiftViolations: jest.fn().mockResolvedValue({ summary: {}, items: [] }),
        amendPlate: jest.fn(),
      };

      const mockRedisDown = {
        incrementWindow: jest.fn().mockResolvedValue({ count: 0, available: false }),
      };

      const moduleRef = await Test.createTestingModule({
        controllers: [TestHealthController, AuthController, OfficerController],
        providers: [
          { provide: ENV_CONFIG, useValue: TEST_ENV },
          { provide: AuthService, useValue: mockAuthService },
          { provide: OfficerService, useValue: mockOfficerService },
          { provide: RedisService, useValue: mockRedisDown },
          RateLimiterService,
          { provide: APP_GUARD, useClass: RateLimitGuard },
          SessionAuthGuard,
          RolesGuard,
          CsrfGuard,
          Reflector,
        ],
      }).compile();

      const app = moduleRef.createNestApplication({ bodyParser: false });
      configureApp(app);
      await app.init();

      try {
        // 0. /health is exempt from throttle and accessible without /api/v1 prefix
        const healthRes = await request(app.getHttpServer()).get('/health');
        expect(healthRes.status).toBe(200);
        expect(healthRes.body.db).toBe('up');

        // 1. Strict whitelist rejects client-supplied amount/status/officerId
        const resRejected = await request(app.getHttpServer())
          .post('/api/v1/officer/violations')
          .set('Cookie', ['ht_session=valid-session-token-123456'])
          .set('X-Requested-With', 'haqqak-taarif')
          .send({
            driverName: 'Test',
            plateNumber: 'خ3-12345',
            plateType: 'PRIVATE_WHITE',
            tariffCode: 'TINT_NO_PERMIT',
            amount: 1,
            status: 'PAID',
          });

        expect(resRejected.status).toBe(400);
        expect(resRejected.body).toMatchObject({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
        });
        expect(typeof resRejected.body.requestId).toBe('string');
        expect(typeof resRejected.body.timestamp).toBe('string');

        // 2. Missing CSRF header on state-changing staff route -> 403
        const resNoCsrf = await request(app.getHttpServer())
          .post('/api/v1/officer/violations')
          .set('Cookie', ['ht_session=valid-session-token-123456'])
          .send({
            driverName: 'Test',
            plateNumber: 'خ3-12345',
            plateType: 'PRIVATE_WHITE',
            tariffCode: 'TINT_NO_PERMIT',
          });

        expect(resNoCsrf.status).toBe(403);
        expect(resNoCsrf.body.code).toBe('CSRF_VALIDATION_FAILED');

        // 3. Disallowed Origin header -> 403
        const resBadOrigin = await request(app.getHttpServer())
          .post('/api/v1/officer/violations')
          .set('Cookie', ['ht_session=valid-session-token-123456'])
          .set('X-Requested-With', 'haqqak-taarif')
          .set('Origin', 'http://evil.example.com')
          .send({
            driverName: 'Test',
            plateNumber: 'خ3-12345',
            plateType: 'PRIVATE_WHITE',
            tariffCode: 'TINT_NO_PERMIT',
          });

        expect(resBadOrigin.status).toBe(403);
        expect(resBadOrigin.body.code).toBe('CSRF_ORIGIN_NOT_ALLOWED');

        // 4. Login sets HttpOnly, SameSite=Lax, secure=false (no Secure attribute)
        //    and enforces 5/15m per badge BEFORE calling AuthService.login
        for (let i = 0; i < 5; i++) {
          const loginRes = await request(app.getHttpServer())
            .post('/api/v1/auth/login')
            .send({ badgeNumber: 'TRF-1042', password: 'Pass@1234' });
          expect(loginRes.status).toBe(200);
          if (i === 0) {
            const setCookieHeader = loginRes.headers['set-cookie']?.[0] || '';
            expect(setCookieHeader).toContain('ht_session=');
            expect(setCookieHeader).toContain('HttpOnly');
            expect(setCookieHeader).toContain('SameSite=Lax');
            expect(setCookieHeader).not.toContain('Secure');
            expect(loginRes.headers['strict-transport-security']).toBeUndefined();
          }
        }
        expect(mockAuthService.login).toHaveBeenCalledTimes(5);

        const rateLimitedLogin = await request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .send({ badgeNumber: 'trf-1042', password: 'Pass@1234' });
        expect(rateLimitedLogin.status).toBe(429);
        expect(rateLimitedLogin.body.code).toBe('RATE_LIMIT_EXCEEDED');
        // Must be blocked BEFORE calling AuthService / DB lookup
        expect(mockAuthService.login).toHaveBeenCalledTimes(5);

        // 5. Payload > 100kb rejected with 413 PAYLOAD_TOO_LARGE
        const hugeRes = await request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .send({ badgeNumber: 'TRF-OTHER', password: 'x'.repeat(110 * 1024) });
        expect(hugeRes.status).toBe(413);
        expect(hugeRes.body.code).toBe('PAYLOAD_TOO_LARGE');
      } finally {
        await app.close();
      }
    });
  });
});
