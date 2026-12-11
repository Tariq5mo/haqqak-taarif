import * as bcrypt from 'bcrypt';
import { normalizeBadgeNumber, normalizePlate } from '../common/utils/plate.util';
import { loadAndValidateEnv } from '../config/env';
import { AuditService } from '../modules/audit/audit.service';
import { ReceiptCryptoService } from '../modules/receipts/receipt-crypto.service';
import { DbService } from './db.service';

export async function seedDatabase(
  db: DbService,
  auditService: AuditService,
  receiptCrypto: ReceiptCryptoService,
): Promise<{ seeded: boolean }> {
  const passwordHash = await bcrypt.hash('Pass@1234', 10);

  return db.withTransaction(async (client) => {
    // 1. Upsert 4 Departments
    const deptSpecs = [
      { code: 'OMDURMAN', nameAr: 'قسم مرور أمدرمان' },
      { code: 'KHARTOUM', nameAr: 'قسم مرور الخرطوم' },
      { code: 'OPERATIONS', nameAr: 'رئاسة العمليات' },
      { code: 'HIGHWAY', nameAr: 'المرور السريع' },
    ];

    const deptIdByCode = new Map<string, string>();
    for (const dept of deptSpecs) {
      const res = await client.query<{ id: string }>(
        `INSERT INTO departments (code, name_ar, is_active)
         VALUES ($1, $2, TRUE)
         ON CONFLICT (code) DO UPDATE SET name_ar = EXCLUDED.name_ar
         RETURNING id`,
        [dept.code, dept.nameAr],
      );
      deptIdByCode.set(dept.code, res.rows[0].id);
    }

    // 2. Upsert 3 Users (all password Pass@1234)
    const userSpecs = [
      {
        badgeNumber: normalizeBadgeNumber('TRF-1042'),
        fullName: 'النقيب عثمان خالد',
        role: 'OFFICER',
        deptCode: 'OMDURMAN',
      },
      {
        badgeNumber: normalizeBadgeNumber('ADM-0001'),
        fullName: 'المقدم سارة حسن',
        role: 'ADMIN',
        deptCode: 'OPERATIONS',
      },
      {
        badgeNumber: normalizeBadgeNumber('AUD-0001'),
        fullName: 'المراقب طارق علي',
        role: 'AUDITOR',
        deptCode: 'OPERATIONS',
      },
    ];

    const userIdByBadge = new Map<string, string>();
    for (const u of userSpecs) {
      const deptId = deptIdByCode.get(u.deptCode)!;
      const res = await client.query<{ id: string }>(
        `INSERT INTO users (badge_number, full_name, role, department_id, password_hash, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE)
         ON CONFLICT (badge_number) DO UPDATE
           SET full_name = EXCLUDED.full_name,
               role = EXCLUDED.role,
               department_id = EXCLUDED.department_id
         RETURNING id`,
        [u.badgeNumber, u.fullName, u.role, deptId, passwordHash],
      );
      userIdByBadge.set(u.badgeNumber, res.rows[0].id);
    }

    const officerId = userIdByBadge.get('TRF-1042')!;
    const adminId = userIdByBadge.get('ADM-0001')!;
    const omdurmanId = deptIdByCode.get('OMDURMAN')!;

    // 3. Upsert 7 Tariffs (preserve existing version/amount if already present to stay idempotent)
    const tariffSpecs = [
      {
        code: 'TINT_NO_PERMIT',
        titleAr: 'تظليل بدون تصديق',
        plateScope: 'ALL',
        settlementMode: 'INSTANT_SETTLEMENT',
        amountSdg: 35000,
      },
      {
        code: 'UNLICENSED',
        titleAr: 'عدم ترخيص المركبة',
        plateScope: 'ALL',
        settlementMode: 'INSTANT_SETTLEMENT',
        amountSdg: 50000,
      },
      {
        code: 'NO_PRACTICE_CARD',
        titleAr: 'غياب كرت المزاولة',
        plateScope: 'COMMERCIAL_GREEN',
        settlementMode: 'INSTANT_SETTLEMENT',
        amountSdg: 30000,
      },
      {
        code: 'NO_MONTHLY_INSPECTION',
        titleAr: 'غياب التفتيش الشهري',
        plateScope: 'COMMERCIAL_GREEN',
        settlementMode: 'INSTANT_SETTLEMENT',
        amountSdg: 30000,
      },
      {
        code: 'RED_LIGHT',
        titleAr: 'قطع إشارة حمراء',
        plateScope: 'ALL',
        settlementMode: 'COURT_OR_IMPOUND',
        amountSdg: null,
      },
      {
        code: 'WRONG_WAY',
        titleAr: 'عكس الاتجاه',
        plateScope: 'ALL',
        settlementMode: 'COURT_OR_IMPOUND',
        amountSdg: null,
      },
      {
        code: 'NO_DRIVER_LICENSE',
        titleAr: 'القيادة بدون رخصة',
        plateScope: 'ALL',
        settlementMode: 'COURT_OR_IMPOUND',
        amountSdg: null,
      },
    ];

    const tariffByCode = new Map<
      string,
      { id: string; version: number; settlementMode: string; amountSdg: number | null }
    >();

    for (const t of tariffSpecs) {
      const existing = await client.query<{
        id: string;
        version: number;
        settlement_mode: string;
        amount_sdg: string | null;
      }>('SELECT id, version, settlement_mode, amount_sdg FROM tariff_catalog WHERE code = $1', [
        t.code,
      ]);

      if (existing.rows.length > 0) {
        const row = existing.rows[0];
        tariffByCode.set(t.code, {
          id: row.id,
          version: row.version,
          settlementMode: row.settlement_mode,
          amountSdg: row.amount_sdg !== null ? Number(row.amount_sdg) : null,
        });
      } else {
        const inserted = await client.query<{
          id: string;
          version: number;
          settlement_mode: string;
          amount_sdg: string | null;
        }>(
          `INSERT INTO tariff_catalog (
            code, title_ar, plate_scope, settlement_mode, amount_sdg, version, is_active, updated_by
          ) VALUES ($1, $2, $3, $4, $5, 1, TRUE, $6)
          RETURNING id, version, settlement_mode, amount_sdg`,
          [t.code, t.titleAr, t.plateScope, t.settlementMode, t.amountSdg, adminId],
        );
        const row = inserted.rows[0];
        tariffByCode.set(t.code, {
          id: row.id,
          version: row.version,
          settlementMode: row.settlement_mode,
          amountSdg: row.amount_sdg !== null ? Number(row.amount_sdg) : null,
        });
      }
    }

    // 4. Check if demo violations are already seeded (idempotency check)
    const demoCheck = await client.query<{ id: string }>(
      "SELECT id FROM violations WHERE reference_code = 'HT-2026-100001'",
    );
    if (demoCheck.rows.length > 0) {
      return { seeded: false };
    }

    const now = new Date();
    const minutesAgo = (mins: number) => new Date(now.getTime() - mins * 60 * 1000);

    const demoViolations = [
      {
        referenceCode: 'HT-2026-100001',
        tariffCode: 'TINT_NO_PERMIT',
        driverName: 'محمد عبدالله التوم',
        plateNumber: normalizePlate('خ3-48291'),
        plateType: 'PRIVATE_WHITE',
        status: 'PAID',
        issuedAt: minutesAgo(90),
      },
      {
        referenceCode: 'HT-2026-100002',
        tariffCode: 'UNLICENSED',
        driverName: 'أحمد إبراهيم الصادق',
        plateNumber: normalizePlate('خ4-11220'),
        plateType: 'PRIVATE_WHITE',
        status: 'UNPAID',
        issuedAt: minutesAgo(3),
      },
      {
        referenceCode: 'HT-2026-100003',
        tariffCode: 'RED_LIGHT',
        driverName: 'ياسر دفع الله نور',
        plateNumber: normalizePlate('خ2-77890'),
        plateType: 'PRIVATE_WHITE',
        status: 'REFERRED_TO_COURT',
        issuedAt: minutesAgo(180),
      },
      {
        referenceCode: 'HT-2026-100004',
        tariffCode: 'NO_PRACTICE_CARD',
        plateNumber: normalizePlate('خ5-99012'),
        driverName: 'عادل حسن البشير',
        plateType: 'COMMERCIAL_GREEN',
        status: 'UNPAID',
        issuedAt: minutesAgo(120),
      },
      {
        referenceCode: 'HT-2026-100005',
        tariffCode: 'NO_PRACTICE_CARD',
        plateNumber: normalizePlate('خ5-99012'),
        driverName: 'عادل حسن البشير',
        plateType: 'COMMERCIAL_GREEN',
        status: 'UNPAID',
        issuedAt: minutesAgo(20),
      },
    ];

    const violationIdByRef = new Map<string, string>();

    for (const v of demoViolations) {
      const tariff = tariffByCode.get(v.tariffCode)!;
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO violations (
          reference_code, department_id, officer_id, tariff_id,
          tariff_version_snapshot, settlement_mode_snapshot, amount_snapshot_sdg,
          driver_name, plate_number, plate_type, status, amendment_count, issued_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 0, $12)
        RETURNING id`,
        [
          v.referenceCode,
          omdurmanId,
          officerId,
          tariff.id,
          tariff.version,
          tariff.settlementMode,
          tariff.amountSdg,
          v.driverName,
          v.plateNumber,
          v.plateType,
          v.status,
          v.issuedAt,
        ],
      );

      const violationId = inserted.rows[0].id;
      violationIdByRef.set(v.referenceCode, violationId);

      await auditService.appendAuditEvent(client, {
        eventType: 'VIOLATION_CREATED',
        actorType: 'OFFICER',
        actorId: officerId,
        entityType: 'VIOLATION',
        entityId: violationId,
        payload: {
          referenceCode: v.referenceCode,
          tariffCode: v.tariffCode,
          tariffVersion: tariff.version,
          settlementMode: tariff.settlementMode,
          amountSdg: tariff.amountSdg,
          plateNumber: v.plateNumber,
          plateType: v.plateType,
          status: v.status,
        },
      });
    }

    // 5. Payment + Signed Receipt + Open Dispute for HT-2026-100001
    const paidViolationId = violationIdByRef.get('HT-2026-100001')!;
    const paidAt = minutesAgo(45);
    const validUntil = new Date(paidAt.getTime() + 24 * 60 * 60 * 1000);
    const amountSdg = 35000;
    const providerTxRef = 'BNK-SIM-20261211-50001';

    const paymentRes = await client.query<{ id: string }>(
      `INSERT INTO payments (
        violation_id, idempotency_key, amount_sdg, provider_channel,
        provider_tx_ref, status, initiated_at, completed_at
      ) VALUES ($1, $2, $3, 'BANKAK_SIM', $4, 'SUCCEEDED', $5, $6)
      RETURNING id`,
      [paidViolationId, 'seed-pay-ht-2026-100001', amountSdg, providerTxRef, paidAt, paidAt],
    );
    const paymentId = paymentRes.rows[0].id;

    const receiptCode = 'RCP-2026-500001';
    const plate1 = normalizePlate('خ3-48291');
    const signatureHmac = receiptCrypto.signReceipt({
      receiptCode,
      violationRef: 'HT-2026-100001',
      plateNumber: plate1,
      amountSdg,
      paidAt,
      validUntil,
    });

    await client.query(
      `INSERT INTO receipts (
        receipt_code, violation_id, payment_id, amount_sdg,
        paid_at, valid_until, signature_hmac, signature_version
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, 1)`,
      [receiptCode, paidViolationId, paymentId, amountSdg, paidAt, validUntil, signatureHmac],
    );

    await auditService.appendAuditEvent(client, {
      eventType: 'PAYMENT_SUCCEEDED',
      actorType: 'CITIZEN',
      actorId: null,
      entityType: 'PAYMENT',
      entityId: paymentId,
      payload: {
        violationId: paidViolationId,
        referenceCode: 'HT-2026-100001',
        receiptCode,
        providerTxRef,
        amountSdg,
      },
    });

    const disputeRes = await client.query<{ id: string }>(
      `INSERT INTO disputes (
        tracking_code, violation_id, reason, citizen_phone, status
      ) VALUES ($1, $2, $3, $4, 'OPEN')
      RETURNING id`,
      [
        'DSP-2026-3001',
        paidViolationId,
        'لدي تصديق تظليل ساري المفعول صادر من الإدارة العامة للمرور وأرجو مراجعة المخالفة.',
        '0912345678',
      ],
    );
    const disputeId = disputeRes.rows[0].id;

    await auditService.appendAuditEvent(client, {
      eventType: 'DISPUTE_CREATED',
      actorType: 'CITIZEN',
      actorId: null,
      entityType: 'DISPUTE',
      entityId: disputeId,
      payload: {
        trackingCode: 'DSP-2026-3001',
        violationId: paidViolationId,
        referenceCode: 'HT-2026-100001',
        status: 'OPEN',
      },
    });

    return { seeded: true };
  });
}

async function main(): Promise<void> {
  const env = loadAndValidateEnv();
  const db = new DbService(env);
  const auditService = new AuditService(db);
  const receiptCrypto = new ReceiptCryptoService(env);

  try {
    const result = await seedDatabase(db, auditService, receiptCrypto);
    console.log(
      result.seeded
        ? 'Demo seed data inserted successfully.'
        : 'Demo seed data already present; skipped cleanly.',
    );
  } finally {
    await db.onModuleDestroy();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Seeding failed:', err);
    process.exit(1);
  });
}
