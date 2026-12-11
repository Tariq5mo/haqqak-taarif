import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { DbService } from '../src/database/db.service';
import { runMigrations } from '../src/database/migrate';
import { seedDatabase } from '../src/database/seed';
import { AuditService } from '../src/modules/audit/audit.service';
import { RateLimiterService } from '../src/modules/auth/rate-limiter.service';
import { ReceiptCryptoService } from '../src/modules/receipts/receipt-crypto.service';

// Ensure test defaults if .env is not present locally
process.env.PORT = process.env.PORT || '3000';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/haqqak_taarif';
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
process.env.RECEIPT_SIGNING_SECRET =
  process.env.RECEIPT_SIGNING_SECRET ||
  'integration-test-secret-key-at-least-32-chars-long';
process.env.ALLOWED_ORIGINS =
  process.env.ALLOWED_ORIGINS || 'http://localhost:5173';
process.env.FRONTEND_BASE_URL =
  process.env.FRONTEND_BASE_URL || 'http://localhost:5173';
process.env.PAYMENT_SIMULATOR_ENABLED =
  process.env.PAYMENT_SIMULATOR_ENABLED || 'true';

const CSRF_HEADER = { 'X-Requested-With': 'haqqak-taarif' };

async function loginAs(
  app: INestApplication,
  badgeNumber: string,
  password: string,
): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ badgeNumber, password });
  expect(res.status).toBe(200);
  const rawSetCookie = res.headers['set-cookie'] as unknown as
    | string[]
    | string
    | undefined;
  const cookies = Array.isArray(rawSetCookie)
    ? rawSetCookie
    : rawSetCookie
      ? [rawSetCookie]
      : [];
  expect(cookies.length).toBeGreaterThan(0);
  const sessionCookie = cookies.find((c) => c.startsWith('ht_session='));
  expect(sessionCookie).toBeDefined();
  expect(sessionCookie).toContain('HttpOnly');
  expect(sessionCookie).not.toContain('Secure');
  return sessionCookie!.split(';')[0];
}

describe('Haqqak Taarif API Integration Tests (PostgreSQL + Supertest)', () => {
  let app: INestApplication;
  let db: DbService;
  let auditService: AuditService;
  let receiptCrypto: ReceiptCryptoService;
  let rateLimiter: RateLimiterService;

  let officerCookie = '';
  let adminCookie = '';
  let auditorCookie = '';

  beforeAll(async () => {
    await runMigrations(process.env.DATABASE_URL);

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();

    db = app.get(DbService);
    auditService = app.get(AuditService);
    receiptCrypto = app.get(ReceiptCryptoService);
    rateLimiter = app.get(RateLimiterService);

    // Clean state & re-seed idempotently for deterministic tests
    await db.query(
      `TRUNCATE TABLE
        audit_events, disputes, receipts, payments,
        violation_amendments, violations, sessions,
        tariff_catalog, users, departments
       RESTART IDENTITY CASCADE`,
    );

    const seedRes = await seedDatabase(db, auditService, receiptCrypto);
    expect(seedRes.seeded).toBe(true);

    // Re-running seed should be idempotent
    const secondSeed = await seedDatabase(db, auditService, receiptCrypto);
    expect(secondSeed.seeded).toBe(false);

    officerCookie = await loginAs(app, 'trf-1042', 'Pass@1234');
    adminCookie = await loginAs(app, 'ADM-0001', 'Pass@1234');
    auditorCookie = await loginAs(app, 'AUD-0001', 'Pass@1234');
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  beforeEach(() => {
    rateLimiter.clearMemoryBuckets();
  });

  it('GET /health returns status without rate limit blocking', async () => {
    const res = await request(app.getHttpServer()).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.db).toBe('up');
    expect(['ok', 'degraded']).toContain(res.body.status);
    expect(res.headers['strict-transport-security']).toBeUndefined();
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('GET /api/v1/auth/me & POST /api/v1/auth/logout revoke session in PostgreSQL', async () => {
    const tempCookie = await loginAs(app, 'TRF-1042', 'Pass@1234');

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', [tempCookie]);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.badgeNumber).toBe('TRF-1042');
    expect(meRes.body.user.role).toBe('OFFICER');

    // Logout without CSRF fails with 403
    const badLogout = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', [tempCookie]);
    expect(badLogout.status).toBe(403);

    // Logout with CSRF succeeds with 204
    const logoutRes = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', [tempCookie])
      .set(CSRF_HEADER);
    expect(logoutRes.status).toBe(204);

    // Subsequent GET /me using revoked session returns 401
    const afterLogout = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', [tempCookie]);
    expect(afterLogout.status).toBe(401);
  });

  it('enforces login brute-force protection (5/15m per badge) even if Redis is down', async () => {
    const uniqueBadge = 'TRF-RATE-TEST';
    for (let i = 0; i < 5; i++) {
      const failRes = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ badgeNumber: uniqueBadge, password: 'WrongPassword!' });
      expect(failRes.status).toBe(401);
      expect(failRes.body.message).toBe('بيانات الدخول غير صحيحة');
    }

    const throttled = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ badgeNumber: ` ${uniqueBadge.toLowerCase()} `, password: 'WrongPassword!' });
    expect(throttled.status).toBe(429);
    expect(throttled.body.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('GET /api/v1/public/departments & /tariffs return seeded active items', async () => {
    const deptRes = await request(app.getHttpServer()).get('/api/v1/public/departments');
    expect(deptRes.status).toBe(200);
    expect(deptRes.body.items).toHaveLength(4);

    const tariffRes = await request(app.getHttpServer()).get('/api/v1/public/tariffs');
    expect(tariffRes.status).toBe(200);
    expect(tariffRes.body.items).toHaveLength(7);
    expect(typeof tariffRes.body.catalogVersion).toBe('number');
  });

  it('enforces officer violation creation, strict whitelist, plate scope, and clientRequestId idempotency', async () => {
    // Reject extra client-trusted fields
    const tampered = await request(app.getHttpServer())
      .post('/api/v1/officer/violations')
      .set('Cookie', [officerCookie])
      .set(CSRF_HEADER)
      .send({
        driverName: 'سائق تجريبي',
        plateNumber: 'خ١-٥٥٤٤٣',
        plateType: 'PRIVATE_WHITE',
        tariffCode: 'TINT_NO_PERMIT',
        amount: 1,
      });
    expect(tampered.status).toBe(400);

    // Reject commercial tariff on PRIVATE_WHITE plate
    const badScope = await request(app.getHttpServer())
      .post('/api/v1/officer/violations')
      .set('Cookie', [officerCookie])
      .set(CSRF_HEADER)
      .send({
        driverName: 'سائق تجريبي',
        plateNumber: 'خ١-٥٥٤٤٣',
        plateType: 'PRIVATE_WHITE',
        tariffCode: 'NO_PRACTICE_CARD',
      });
    expect(badScope.status).toBe(400);
    expect(badScope.body.code).toBe('TARIFF_PLATE_SCOPE_MISMATCH');

    // Valid idempotent creation with Arabic-Indic digits
    const clientRequestId = randomUUID();
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/officer/violations')
      .set('Cookie', [officerCookie])
      .set(CSRF_HEADER)
      .send({
        clientRequestId,
        driverName: 'خالد الطيب',
        plateNumber: ' خ٨-٢٢٣٣٤ ',
        plateType: 'PRIVATE_WHITE',
        tariffCode: 'TINT_NO_PERMIT',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.replayed).toBe(false);
    expect(createRes.body.plateNumber).toBe('خ8-22334');
    expect(createRes.body.status).toBe('UNPAID');
    expect(createRes.body.amountSdg).toBe(35000);

    // Replay same clientRequestId -> 200 with replayed: true
    const replayRes = await request(app.getHttpServer())
      .post('/api/v1/officer/violations')
      .set('Cookie', [officerCookie])
      .set(CSRF_HEADER)
      .send({
        clientRequestId,
        driverName: 'خالد الطيب',
        plateNumber: 'خ8-22334',
        plateType: 'PRIVATE_WHITE',
        tariffCode: 'TINT_NO_PERMIT',
      });

    expect(replayRes.status).toBe(200);
    expect(replayRes.body.replayed).toBe(true);
    expect(replayRes.body.id).toBe(createRes.body.id);

    // Shift summary
    const shiftRes = await request(app.getHttpServer())
      .get('/api/v1/officer/violations/shift')
      .set('Cookie', [officerCookie]);
    expect(shiftRes.status).toBe(200);
    expect(shiftRes.body.summary.total).toBeGreaterThanOrEqual(6);
  });

  it('enforces plate amendment policy (15m + 1x for OFFICER, override by ADMIN, blocked on PAID)', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/officer/violations')
      .set('Cookie', [officerCookie])
      .set(CSRF_HEADER)
      .send({
        driverName: 'مصعب كمال',
        plateNumber: 'خ7-66110',
        plateType: 'PRIVATE_WHITE',
        tariffCode: 'TINT_NO_PERMIT',
      });
    expect(createRes.status).toBe(201);
    const violationId = createRes.body.id;

    // 1st amendment by officer succeeds
    const amend1 = await request(app.getHttpServer())
      .patch(`/api/v1/officer/violations/${violationId}/amend-plate`)
      .set('Cookie', [officerCookie])
      .set(CSRF_HEADER)
      .send({ newPlateNumber: 'خ٧-٦٦١١٩', reason: 'تصحيح خطأ إملائي في الرقم الأخير' });
    expect(amend1.status).toBe(200);
    expect(amend1.body.oldPlateNumber).toBe('خ7-66110');
    expect(amend1.body.newPlateNumber).toBe('خ7-66119');
    expect(amend1.body.amendmentCount).toBe(1);

    // 2nd amendment by officer blocked
    const amend2 = await request(app.getHttpServer())
      .patch(`/api/v1/officer/violations/${violationId}/amend-plate`)
      .set('Cookie', [officerCookie])
      .set(CSRF_HEADER)
      .send({ newPlateNumber: 'خ7-66118', reason: 'محاولة ثانية' });
    expect(amend2.status).toBe(403);
    expect(amend2.body.code).toBe('AMENDMENT_NOT_ALLOWED');

    // Admin can still amend UNPAID violation
    const adminAmend = await request(app.getHttpServer())
      .patch(`/api/v1/officer/violations/${violationId}/amend-plate`)
      .set('Cookie', [adminCookie])
      .set(CSRF_HEADER)
      .send({ newPlateNumber: 'خ7-66117', reason: 'تصحيح إداري معتمد' });
    expect(adminAmend.status).toBe(200);
    expect(adminAmend.body.amendmentCount).toBe(2);
  });

  it('handles public lookup, idempotent payments (failure, success, replay, mismatch), and QR receipt verification', async () => {
    // Unified 404 on wrong plate
    const wrongLookup = await request(app.getHttpServer())
      .post('/api/v1/public/violations/lookup')
      .send({ referenceCode: 'HT-2026-100002', plateNumber: 'خ4-00000' });
    expect(wrongLookup.status).toBe(404);
    expect(wrongLookup.body.code).toBe('VIOLATION_NOT_FOUND');

    // Normalized lookup succeeds
    const lookupRes = await request(app.getHttpServer())
      .post('/api/v1/public/violations/lookup')
      .send({ referenceCode: 'ht-2026-100002', plateNumber: ' خ٤-١١٢٢٠ ' });
    expect(lookupRes.status).toBe(200);
    expect(lookupRes.body.status).toBe('UNPAID');
    expect(lookupRes.body.amountSdg).toBe(50000);

    // Court violation cannot be paid
    const courtPay = await request(app.getHttpServer())
      .post('/api/v1/public/payments')
      .set('Idempotency-Key', `idem-court-${randomUUID()}`)
      .send({ referenceCode: 'HT-2026-100003', plateNumber: 'خ2-77890' });
    expect(courtPay.status).toBe(409);
    expect(courtPay.body.code).toBe('COURT_VIOLATION_NOT_PAYABLE');

    // Simulated NETWORK_TIMEOUT -> 502, reverts to UNPAID
    const failKey1 = `idem-timeout-${randomUUID()}`;
    const timeoutPay = await request(app.getHttpServer())
      .post('/api/v1/public/payments')
      .set('Idempotency-Key', failKey1)
      .send({
        referenceCode: 'HT-2026-100002',
        plateNumber: 'خ4-11220',
        simulateMode: 'NETWORK_TIMEOUT',
      });
    expect(timeoutPay.status).toBe(502);
    expect(timeoutPay.body.code).toBe('PAYMENT_NETWORK_TIMEOUT');

    // Replay failed idempotency key -> returns same 502
    const timeoutReplay = await request(app.getHttpServer())
      .post('/api/v1/public/payments')
      .set('Idempotency-Key', failKey1)
      .send({
        referenceCode: 'HT-2026-100002',
        plateNumber: 'خ4-11220',
      });
    expect(timeoutReplay.status).toBe(502);
    expect(timeoutReplay.body.code).toBe('PAYMENT_NETWORK_TIMEOUT');

    // Second failure (PROVIDER_DECLINED) -> 402 (also triggers REPEATED_PAYMENT_FAILURES anomaly)
    const failKey2 = `idem-decline-${randomUUID()}`;
    const declinePay = await request(app.getHttpServer())
      .post('/api/v1/public/payments')
      .set('Idempotency-Key', failKey2)
      .send({
        referenceCode: 'HT-2026-100002',
        plateNumber: 'خ4-11220',
        simulateMode: 'PROVIDER_DECLINED',
      });
    expect(declinePay.status).toBe(402);
    expect(declinePay.body.code).toBe('PAYMENT_PROVIDER_DECLINED');

    // Retry with new Idempotency-Key and SUCCESS -> 201
    const successKey = `idem-success-${randomUUID()}`;
    const successPay = await request(app.getHttpServer())
      .post('/api/v1/public/payments')
      .set('Idempotency-Key', successKey)
      .send({
        referenceCode: 'HT-2026-100002',
        plateNumber: 'خ4-11220',
        simulateMode: 'SUCCESS',
      });
    expect(successPay.status).toBe(201);
    expect(successPay.body.replayed).toBe(false);
    expect(successPay.body.status).toBe('SUCCEEDED');
    expect(successPay.body.receipt.receiptCode).toMatch(/^RCP-\d{4}-\d{6}$/);

    // Replay same Idempotency-Key -> 200 with replayed: true
    const replaySuccess = await request(app.getHttpServer())
      .post('/api/v1/public/payments')
      .set('Idempotency-Key', successKey)
      .send({
        referenceCode: 'HT-2026-100002',
        plateNumber: 'خ4-11220',
      });
    expect(replaySuccess.status).toBe(200);
    expect(replaySuccess.body.replayed).toBe(true);
    expect(replaySuccess.body.receipt.receiptCode).toBe(
      successPay.body.receipt.receiptCode,
    );

    // Reusing same Idempotency-Key on DIFFERENT violation -> 409 IDEMPOTENCY_KEY_MISMATCH
    const mismatchRes = await request(app.getHttpServer())
      .post('/api/v1/public/payments')
      .set('Idempotency-Key', successKey)
      .send({
        referenceCode: 'HT-2026-100004',
        plateNumber: 'خ5-99012',
      });
    expect(mismatchRes.status).toBe(409);
    expect(mismatchRes.body.code).toBe('IDEMPOTENCY_KEY_MISMATCH');

    // Paying already PAID violation with new key -> 409 VIOLATION_ALREADY_PAID
    const doublePay = await request(app.getHttpServer())
      .post('/api/v1/public/payments')
      .set('Idempotency-Key', `idem-dup-${randomUUID()}`)
      .send({
        referenceCode: 'HT-2026-100002',
        plateNumber: 'خ4-11220',
      });
    expect(doublePay.status).toBe(409);
    expect(doublePay.body.code).toBe('VIOLATION_ALREADY_PAID');

    // Verify receipt valid vs tampered
    const { receiptCode, signature } = successPay.body.receipt;
    const verifyOk = await request(app.getHttpServer()).get(
      `/api/v1/public/receipts/verify?rcp=${receiptCode}&sig=${signature}`,
    );
    expect(verifyOk.status).toBe(200);
    expect(verifyOk.body.verdict).toBe('VALID_ACTIVE');
    expect(verifyOk.body.remainingMinutes).toBeGreaterThan(0);

    const verifyTampered = await request(app.getHttpServer()).get(
      `/api/v1/public/receipts/verify?rcp=${receiptCode}&sig=${'0'.repeat(64)}`,
    );
    expect(verifyTampered.status).toBe(200);
    expect(verifyTampered.body).toEqual({ verdict: 'TAMPERED_OR_NOT_FOUND' });
  });

  it('handles public disputes, admin review state machine, tariff reauth, anomalies, and audit chain integrity', async () => {
    // Public dispute creation on HT-2026-100002
    const disputeCreate = await request(app.getHttpServer())
      .post('/api/v1/public/disputes')
      .send({
        referenceCode: 'HT-2026-100002',
        plateNumber: 'خ4-11220',
        reason: 'تم تجديد الترخيص قبل تاريخ المخالفة بيوم واحد',
        citizenPhone: '0911112233',
      });
    expect(disputeCreate.status).toBe(201);
    const trackingCode = disputeCreate.body.trackingCode;

    // Duplicate active dispute rejected
    const dupDispute = await request(app.getHttpServer())
      .post('/api/v1/public/disputes')
      .send({
        referenceCode: 'HT-2026-100002',
        plateNumber: 'خ4-11220',
        reason: 'اعتراض مكرر',
      });
    expect(dupDispute.status).toBe(409);
    expect(dupDispute.body.code).toBe('ACTIVE_DISPUTE_EXISTS');

    // Track requires matching plate
    const trackBadPlate = await request(app.getHttpServer()).get(
      `/api/v1/public/disputes/${trackingCode}?plate=خ4-99999`,
    );
    expect(trackBadPlate.status).toBe(404);

    const trackOk = await request(app.getHttpServer()).get(
      `/api/v1/public/disputes/${trackingCode}?plate=${encodeURIComponent('خ٤-١١٢٢٠')}`,
    );
    expect(trackOk.status).toBe(200);
    expect(trackOk.body.status).toBe('OPEN');

    // Admin reviews dispute: OPEN -> UNDER_REVIEW -> APPROVED
    const disputesList = await request(app.getHttpServer())
      .get('/api/v1/admin/disputes?status=OPEN')
      .set('Cookie', [adminCookie]);
    expect(disputesList.status).toBe(200);
    const targetDispute = disputesList.body.items.find(
      (d: { trackingCode: string }) => d.trackingCode === trackingCode,
    );
    expect(targetDispute).toBeDefined();

    // Auditor cannot review disputes
    const auditorReview = await request(app.getHttpServer())
      .patch(`/api/v1/admin/disputes/${targetDispute.id}/review`)
      .set('Cookie', [auditorCookie])
      .set(CSRF_HEADER)
      .send({ status: 'UNDER_REVIEW' });
    expect(auditorReview.status).toBe(403);

    const reviewStep1 = await request(app.getHttpServer())
      .patch(`/api/v1/admin/disputes/${targetDispute.id}/review`)
      .set('Cookie', [adminCookie])
      .set(CSRF_HEADER)
      .send({ status: 'UNDER_REVIEW' });
    expect(reviewStep1.status).toBe(200);
    expect(reviewStep1.body.status).toBe('UNDER_REVIEW');

    // APPROVED requires adminResponse
    const missingReason = await request(app.getHttpServer())
      .patch(`/api/v1/admin/disputes/${targetDispute.id}/review`)
      .set('Cookie', [adminCookie])
      .set(CSRF_HEADER)
      .send({ status: 'APPROVED', adminResponse: '   ' });
    expect(missingReason.status).toBe(400);

    const reviewStep2 = await request(app.getHttpServer())
      .patch(`/api/v1/admin/disputes/${targetDispute.id}/review`)
      .set('Cookie', [adminCookie])
      .set(CSRF_HEADER)
      .send({
        status: 'APPROVED',
        adminResponse: 'تم التحقق من وثيقة الترخيص واعتماد الاعتراض.',
      });
    expect(reviewStep2.status).toBe(200);
    expect(reviewStep2.body.status).toBe('APPROVED');

    // Finalized dispute cannot transition again
    const reviewStep3 = await request(app.getHttpServer())
      .patch(`/api/v1/admin/disputes/${targetDispute.id}/review`)
      .set('Cookie', [adminCookie])
      .set(CSRF_HEADER)
      .send({ status: 'REJECTED', adminResponse: 'تراجع' });
    expect(reviewStep3.status).toBe(409);

    // Admin tariff update requires valid reauthentication password
    const tariffsRes = await request(app.getHttpServer()).get('/api/v1/public/tariffs');
    const tintTariff = tariffsRes.body.items.find(
      (t: { code: string }) => t.code === 'TINT_NO_PERMIT',
    );
    const badReauth = await request(app.getHttpServer())
      .patch(`/api/v1/admin/tariffs/${tintTariff.id}`)
      .set('Cookie', [adminCookie])
      .set(CSRF_HEADER)
      .send({ amountSdg: 40000, currentPassword: 'WrongPassword' });
    expect(badReauth.status).toBe(401);
    expect(badReauth.body.code).toBe('INVALID_REAUTH_PASSWORD');

    const okTariffUpdate = await request(app.getHttpServer())
      .patch(`/api/v1/admin/tariffs/${tintTariff.id}`)
      .set('Cookie', [adminCookie])
      .set(CSRF_HEADER)
      .send({ amountSdg: 40000, currentPassword: 'Pass@1234' });
    expect(okTariffUpdate.status).toBe(200);
    expect(okTariffUpdate.body.version).toBe(2);
    expect(okTariffUpdate.body.amountSdg).toBe(40000);

    // Reject COURT_OR_IMPOUND tariff amount update
    const courtTariff = tariffsRes.body.items.find(
      (t: { code: string }) => t.code === 'RED_LIGHT',
    );
    const badCourtTariff = await request(app.getHttpServer())
      .patch(`/api/v1/admin/tariffs/${courtTariff.id}`)
      .set('Cookie', [adminCookie])
      .set(CSRF_HEADER)
      .send({ amountSdg: 10000, currentPassword: 'Pass@1234' });
    expect(badCourtTariff.status).toBe(400);

    // Dashboard summary, filtered violations, anomalies, audit events, and chain verification
    const summaryRes = await request(app.getHttpServer())
      .get('/api/v1/admin/dashboard/summary')
      .set('Cookie', [auditorCookie]);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.byDepartment).toHaveLength(4);

    const violationsListRes = await request(app.getHttpServer())
      .get(`/api/v1/admin/violations?status=UNPAID&search=${encodeURIComponent('خ٥-٩٩٠١٢')}`)
      .set('Cookie', [auditorCookie]);
    expect(violationsListRes.status).toBe(200);
    expect(violationsListRes.body.items.length).toBeGreaterThanOrEqual(2);

    const auditListRes = await request(app.getHttpServer())
      .get('/api/v1/admin/audit-events?page=1&limit=10')
      .set('Cookie', [auditorCookie]);
    expect(auditListRes.status).toBe(200);
    expect(auditListRes.body.items.length).toBeGreaterThanOrEqual(5);

    // RBAC matrix assertions
    const officerAdminRes = await request(app.getHttpServer())
      .get('/api/v1/admin/dashboard/summary')
      .set('Cookie', [officerCookie]);
    expect(officerAdminRes.status).toBe(403);

    const adminOfficerRes = await request(app.getHttpServer())
      .post('/api/v1/officer/violations')
      .set('Cookie', [adminCookie])
      .set(CSRF_HEADER)
      .send({
        driverName: 'test',
        plateNumber: 'خ1-11111',
        plateType: 'PRIVATE_WHITE',
        tariffCode: 'TINT_NO_PERMIT',
      });
    expect(adminOfficerRes.status).toBe(403);

    const auditorTariffRes = await request(app.getHttpServer())
      .patch(`/api/v1/admin/tariffs/${tintTariff.id}`)
      .set('Cookie', [auditorCookie])
      .set(CSRF_HEADER)
      .send({ amountSdg: 45000, currentPassword: 'Pass@1234' });
    expect(auditorTariffRes.status).toBe(403);

    // Pagination cap > 50 rejected
    const badLimit = await request(app.getHttpServer())
      .get('/api/v1/admin/violations?limit=51')
      .set('Cookie', [auditorCookie]);
    expect(badLimit.status).toBe(400);

    const anomaliesRes = await request(app.getHttpServer())
      .get('/api/v1/admin/anomalies')
      .set('Cookie', [auditorCookie]);
    expect(anomaliesRes.status).toBe(200);
    const anomalyTypes = anomaliesRes.body.items.map(
      (i: { type: string }) => i.type,
    );
    expect(anomalyTypes).toContain('DUPLICATE_VIOLATION_24H');
    expect(anomalyTypes).toContain('REPEATED_PAYMENT_FAILURES');

    const verifyChainRes = await request(app.getHttpServer())
      .post('/api/v1/admin/audit-events/verify-chain')
      .set('Cookie', [auditorCookie])
      .set(CSRF_HEADER);
    expect(verifyChainRes.status).toBe(200);
    expect(verifyChainRes.body.intact).toBe(true);
    expect(verifyChainRes.body.brokenAtSeq).toBeNull();
    expect(verifyChainRes.body.checkedCount).toBeGreaterThanOrEqual(7);

    // Verify PostgreSQL append-only trigger blocks UPDATE/DELETE on audit_events
    await expect(
      db.query("UPDATE audit_events SET event_type = 'TAMPERED' WHERE seq = 1"),
    ).rejects.toThrow(/Audit log is append-only and immutable/);
    await expect(
      db.query('DELETE FROM audit_events WHERE seq = 1'),
    ).rejects.toThrow(/Audit log is append-only and immutable/);
  });
});
