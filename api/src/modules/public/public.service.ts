import { Inject, Injectable } from '@nestjs/common';
import { randomBytes, randomInt } from 'crypto';
import { PoolClient } from 'pg';
import { AppException } from '../../common/errors/app-error';
import { normalizePlate, normalizeReferenceCode } from '../../common/utils/plate.util';
import { ENV_CONFIG } from '../../config/config.module';
import { EnvConfig } from '../../config/env';
import { DbService } from '../../database/db.service';
import { RedisService } from '../../redis/redis.service';
import { AuditService } from '../audit/audit.service';
import { ReceiptCryptoService } from '../receipts/receipt-crypto.service';
import {
  CreateDisputeDto,
  CreatePaymentDto,
  LookupViolationDto,
} from './dto/public.dto';

export const CACHE_KEY_DEPARTMENTS = 'cache:departments:active:v1';
export const CACHE_KEY_TARIFFS = 'cache:tariffs:active:v1';

interface CachedTariffsPayload {
  catalogVersion: number;
  items: Array<{
    id: string;
    code: string;
    titleAr: string;
    plateScope: string;
    settlementMode: string;
    amountSdg: number | null;
    version: number;
  }>;
}

interface CachedReceiptMeta {
  receiptCode: string;
  violationId: string;
  violationRef: string;
  plateNumber: string;
  tariffTitleAr: string;
  amountSdg: number;
  paidAt: string;
  validUntil: string;
  signatureHmac: string;
}

@Injectable()
export class PublicService {
  constructor(
    private readonly db: DbService,
    private readonly redis: RedisService,
    private readonly auditService: AuditService,
    private readonly receiptCrypto: ReceiptCryptoService,
    @Inject(ENV_CONFIG) private readonly env: EnvConfig,
  ) {}

  async getDepartments() {
    const cached = await this.redis.getJson<{
      items: Array<{ id: string; code: string; nameAr: string }>;
    }>(CACHE_KEY_DEPARTMENTS);
    if (cached) {
      return cached;
    }

    const res = await this.db.query<{ id: string; code: string; name_ar: string }>(
      `SELECT id, code, name_ar
       FROM departments
       WHERE is_active = TRUE
       ORDER BY code ASC`,
    );

    const payload = {
      items: res.rows.map((row) => ({
        id: row.id,
        code: row.code,
        nameAr: row.name_ar,
      })),
    };

    await this.redis.setJson(CACHE_KEY_DEPARTMENTS, payload, 3600);
    return payload;
  }

  async getTariffs() {
    const cached = await this.redis.getJson<CachedTariffsPayload>(CACHE_KEY_TARIFFS);
    if (cached) {
      return {
        catalogVersion: cached.catalogVersion,
        fetchedAt: new Date().toISOString(),
        items: cached.items,
      };
    }

    const res = await this.db.query<{
      id: string;
      code: string;
      title_ar: string;
      plate_scope: string;
      settlement_mode: string;
      amount_sdg: string | null;
      version: number;
    }>(
      `SELECT id, code, title_ar, plate_scope, settlement_mode, amount_sdg, version
       FROM tariff_catalog
       WHERE is_active = TRUE
       ORDER BY settlement_mode ASC, code ASC`,
    );

    const items = res.rows.map((row) => ({
      id: row.id,
      code: row.code,
      titleAr: row.title_ar,
      plateScope: row.plate_scope,
      settlementMode: row.settlement_mode,
      amountSdg: row.amount_sdg !== null ? Number(row.amount_sdg) : null,
      version: row.version,
    }));

    const catalogVersion =
      items.length === 0
        ? 1
        : items.reduce((acc, item) => acc + item.version, 0) - items.length + 1;

    await this.redis.setJson(CACHE_KEY_TARIFFS, { catalogVersion, items }, 600);

    return {
      catalogVersion,
      fetchedAt: new Date().toISOString(),
      items,
    };
  }

  private async getAmendmentHistory(violationId: string) {
    const res = await this.db.query<{
      old_plate_number: string;
      new_plate_number: string;
      reason: string;
      created_at: Date;
    }>(
      `SELECT old_plate_number, new_plate_number, reason, created_at
       FROM violation_amendments
       WHERE violation_id = $1
       ORDER BY created_at ASC`,
      [violationId],
    );

    return res.rows.map((row) => ({
      oldPlateNumber: row.old_plate_number,
      newPlateNumber: row.new_plate_number,
      reason: row.reason,
      createdAt: row.created_at.toISOString(),
    }));
  }

  async lookupViolation(dto: LookupViolationDto) {
    const refCode = normalizeReferenceCode(dto.referenceCode);
    const canonicalPlate = normalizePlate(dto.plateNumber);

    if (!refCode || !canonicalPlate) {
      throw new AppException(
        404,
        'VIOLATION_NOT_FOUND',
        'لم يتم العثور على مخالفة مطابقة للمرجع ورقم اللوحة.',
      );
    }

    const vRes = await this.db.query<{
      id: string;
      reference_code: string;
      driver_name: string;
      plate_number: string;
      plate_type: string;
      tariff_code: string;
      tariff_title_ar: string;
      tariff_version_snapshot: number;
      settlement_mode_snapshot: string;
      amount_snapshot_sdg: string | null;
      status: string;
      department_name_ar: string;
      issued_at: Date;
    }>(
      `SELECT
        v.id,
        v.reference_code,
        v.driver_name,
        v.plate_number,
        v.plate_type,
        t.code AS tariff_code,
        t.title_ar AS tariff_title_ar,
        v.tariff_version_snapshot,
        v.settlement_mode_snapshot,
        v.amount_snapshot_sdg,
        v.status,
        d.name_ar AS department_name_ar,
        v.issued_at
      FROM violations v
      JOIN tariff_catalog t ON t.id = v.tariff_id
      JOIN departments d ON d.id = v.department_id
      WHERE v.reference_code = $1 AND v.plate_number = $2
      LIMIT 1`,
      [refCode, canonicalPlate],
    );

    const v = vRes.rows[0];
    if (!v) {
      throw new AppException(
        404,
        'VIOLATION_NOT_FOUND',
        'لم يتم العثور على مخالفة مطابقة للمرجع ورقم اللوحة.',
      );
    }

    const [amendmentHistory, receiptRes, disputeRes] = await Promise.all([
      this.getAmendmentHistory(v.id),
      this.db.query<{
        receipt_code: string;
        provider_tx_ref: string;
        amount_sdg: string;
        paid_at: Date;
        valid_until: Date;
        signature_hmac: string;
      }>(
        `SELECT
          r.receipt_code,
          p.provider_tx_ref,
          r.amount_sdg,
          r.paid_at,
          r.valid_until,
          r.signature_hmac
        FROM receipts r
        JOIN payments p ON p.id = r.payment_id
        WHERE r.violation_id = $1
        LIMIT 1`,
        [v.id],
      ),
      this.db.query<{
        tracking_code: string;
        status: string;
        created_at: Date;
      }>(
        `SELECT tracking_code, status, created_at
         FROM disputes
         WHERE violation_id = $1
         ORDER BY
           CASE WHEN status IN ('OPEN', 'UNDER_REVIEW') THEN 0 ELSE 1 END,
           created_at DESC
         LIMIT 1`,
        [v.id],
      ),
    ]);

    const receiptRow = receiptRes.rows[0];
    const receipt = receiptRow
      ? {
          receiptCode: receiptRow.receipt_code,
          providerTxRef: receiptRow.provider_tx_ref,
          amountSdg: Number(receiptRow.amount_sdg),
          paidAt: receiptRow.paid_at.toISOString(),
          validUntil: receiptRow.valid_until.toISOString(),
          signature: receiptRow.signature_hmac,
          verifyUrl: this.receiptCrypto.buildVerifyUrl(
            receiptRow.receipt_code,
            receiptRow.signature_hmac,
          ),
        }
      : null;

    const disputeRow = disputeRes.rows[0];
    const activeDispute = disputeRow
      ? {
          trackingCode: disputeRow.tracking_code,
          status: disputeRow.status,
          createdAt: disputeRow.created_at.toISOString(),
        }
      : null;

    return {
      id: v.id,
      referenceCode: v.reference_code,
      driverName: v.driver_name,
      plateNumber: v.plate_number,
      plateType: v.plate_type,
      tariffCode: v.tariff_code,
      tariffTitleAr: v.tariff_title_ar,
      tariffVersion: v.tariff_version_snapshot,
      settlementMode: v.settlement_mode_snapshot,
      amountSdg: v.amount_snapshot_sdg !== null ? Number(v.amount_snapshot_sdg) : null,
      status: v.status,
      departmentNameAr: v.department_name_ar,
      issuedAt: v.issued_at.toISOString(),
      amendmentHistory,
      receipt,
      activeDispute,
    };
  }

  private async insertReceiptWithUniqueCode(
    client: PoolClient,
    params: {
      violationId: string;
      violationRef: string;
      plateNumber: string;
      paymentId: string;
      amountSdg: number;
      paidAt: Date;
      validUntil: Date;
    },
  ): Promise<{ receiptCode: string; signatureHmac: string }> {
    const year = new Date().getUTCFullYear();

    for (let attempt = 0; attempt < 5; attempt++) {
      const receiptCode = `RCP-${year}-${randomInt(100000, 1000000)}`;
      const signatureHmac = this.receiptCrypto.signReceipt({
        receiptCode,
        violationRef: params.violationRef,
        plateNumber: params.plateNumber,
        amountSdg: params.amountSdg,
        paidAt: params.paidAt,
        validUntil: params.validUntil,
      });

      await client.query('SAVEPOINT sp_insert_receipt');
      try {
        await client.query(
          `INSERT INTO receipts (
            receipt_code, violation_id, payment_id, amount_sdg,
            paid_at, valid_until, signature_hmac, signature_version
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, 1)`,
          [
            receiptCode,
            params.violationId,
            params.paymentId,
            params.amountSdg,
            params.paidAt,
            params.validUntil,
            signatureHmac,
          ],
        );
        await client.query('RELEASE SAVEPOINT sp_insert_receipt');
        return { receiptCode, signatureHmac };
      } catch (err: unknown) {
        await client.query('ROLLBACK TO SAVEPOINT sp_insert_receipt');
        const pgErr = err as { code?: string; constraint?: string };
        if (
          pgErr.code === '23505' &&
          pgErr.constraint?.includes('receipt_code') &&
          attempt < 4
        ) {
          continue;
        }
        throw err;
      }
    }

    throw new AppException(500, 'RECEIPT_GENERATION_FAILED', 'تعذر إصدار رمز الإيصال.');
  }

  private generateProviderTxRef(): string {
    const now = new Date();
    const y = now.getUTCFullYear();
    const m = String(now.getUTCMonth() + 1).padStart(2, '0');
    const d = String(now.getUTCDate()).padStart(2, '0');
    const suffix = randomBytes(3).toString('hex').toUpperCase().slice(0, 5);
    return `BNK-SIM-${y}${m}${d}-${suffix}`;
  }

  async processPayment(idempotencyKey: string, dto: CreatePaymentDto) {
    const refCode = normalizeReferenceCode(dto.referenceCode);
    const canonicalPlate = normalizePlate(dto.plateNumber);

    const txResult = await this.db.withTransaction(async (client) => {
      const vLookup = await client.query<{
        id: string;
        reference_code: string;
        plate_number: string;
      }>(
        `SELECT id, reference_code, plate_number
         FROM violations
         WHERE reference_code = $1 AND plate_number = $2
         LIMIT 1`,
        [refCode, canonicalPlate],
      );

      const matchedViolation = vLookup.rows[0];
      if (!matchedViolation) {
        throw new AppException(
          404,
          'VIOLATION_NOT_FOUND',
          'لم يتم العثور على مخالفة مطابقة للمرجع ورقم اللوحة.',
        );
      }

      // Serialize concurrent retries sharing the same Idempotency-Key
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [idempotencyKey]);

      const existingPayRes = await client.query<{
        id: string;
        violation_id: string;
        amount_sdg: string;
        provider_tx_ref: string | null;
        status: string;
        failure_reason: string | null;
      }>(
        `SELECT id, violation_id, amount_sdg, provider_tx_ref, status, failure_reason
         FROM payments
         WHERE idempotency_key = $1
         LIMIT 1`,
        [idempotencyKey],
      );

      if (existingPayRes.rows.length > 0) {
        const existingPay = existingPayRes.rows[0];
        if (existingPay.violation_id !== matchedViolation.id) {
          throw new AppException(
            409,
            'IDEMPOTENCY_KEY_MISMATCH',
            'مفتاح عدم التكرار مستخدم لمخالفة أخرى.',
          );
        }

        if (existingPay.status === 'INITIATED') {
          throw new AppException(
            409,
            'PAYMENT_IN_PROGRESS',
            'توجد عملية سداد جارية لهذه المخالفة.',
          );
        }

        if (existingPay.status === 'FAILED') {
          return {
            outcome: 'FAILED' as const,
            failureReason: existingPay.failure_reason || 'PROVIDER_DECLINED',
          };
        }

        const rRes = await client.query<{
          receipt_code: string;
          paid_at: Date;
          valid_until: Date;
          signature_hmac: string;
        }>(
          `SELECT receipt_code, paid_at, valid_until, signature_hmac
           FROM receipts
           WHERE payment_id = $1
           LIMIT 1`,
          [existingPay.id],
        );

        const r = rRes.rows[0];
        return {
          outcome: 'REPLAYED_SUCCESS' as const,
          body: {
            paymentId: existingPay.id,
            status: 'SUCCEEDED',
            providerTxRef: existingPay.provider_tx_ref,
            amountSdg: Number(existingPay.amount_sdg),
            replayed: true,
            receipt: {
              receiptCode: r.receipt_code,
              paidAt: r.paid_at.toISOString(),
              validUntil: r.valid_until.toISOString(),
              signature: r.signature_hmac,
              verifyUrl: this.receiptCrypto.buildVerifyUrl(
                r.receipt_code,
                r.signature_hmac,
              ),
            },
          },
        };
      }

      // Lock violation row
      const lockedRes = await client.query<{
        id: string;
        reference_code: string;
        plate_number: string;
        settlement_mode_snapshot: string;
        amount_snapshot_sdg: string | null;
        status: string;
      }>(
        `SELECT id, reference_code, plate_number, settlement_mode_snapshot, amount_snapshot_sdg, status
         FROM violations
         WHERE id = $1
         FOR UPDATE`,
        [matchedViolation.id],
      );

      const v = lockedRes.rows[0];
      if (v.settlement_mode_snapshot !== 'INSTANT_SETTLEMENT') {
        throw new AppException(
          409,
          'COURT_VIOLATION_NOT_PAYABLE',
          'هذه المخالفة محالة للمحكمة أو الحجز ولا تقبل السداد الفوري.',
        );
      }

      if (v.status === 'PAID') {
        throw new AppException(
          409,
          'VIOLATION_ALREADY_PAID',
          'تم سداد هذه المخالفة مسبقاً.',
        );
      }

      if (v.status === 'PAYMENT_PENDING') {
        throw new AppException(
          409,
          'PAYMENT_IN_PROGRESS',
          'توجد عملية سداد أخرى قيد التنفيذ حالياً.',
        );
      }

      const amountSdg = Number(v.amount_snapshot_sdg);
      const providerChannel = dto.providerChannel ?? 'BANKAK_SIM';

      const payInsert = await client.query<{ id: string }>(
        `INSERT INTO payments (
          violation_id, idempotency_key, amount_sdg, provider_channel, status
        ) VALUES ($1, $2, $3, $4, 'INITIATED')
        RETURNING id`,
        [v.id, idempotencyKey, amountSdg, providerChannel],
      );
      const paymentId = payInsert.rows[0].id;

      await client.query(
        "UPDATE violations SET status = 'PAYMENT_PENDING' WHERE id = $1",
        [v.id],
      );

      const effectiveMode = this.env.paymentSimulatorEnabled
        ? (dto.simulateMode ?? 'SUCCESS')
        : 'SUCCESS';

      if (effectiveMode === 'NETWORK_TIMEOUT' || effectiveMode === 'PROVIDER_DECLINED') {
        const failureReason =
          effectiveMode === 'NETWORK_TIMEOUT'
            ? 'PROVIDER_TIMEOUT'
            : 'PROVIDER_DECLINED';

        await client.query(
          `UPDATE payments
           SET status = 'FAILED', failure_reason = $1, completed_at = NOW()
           WHERE id = $2`,
          [failureReason, paymentId],
        );

        await client.query(
          "UPDATE violations SET status = 'UNPAID' WHERE id = $1",
          [v.id],
        );

        await this.auditService.appendAuditEvent(client, {
          eventType: 'PAYMENT_FAILED',
          actorType: 'CITIZEN',
          actorId: null,
          entityType: 'PAYMENT',
          entityId: paymentId,
          payload: {
            violationId: v.id,
            referenceCode: v.reference_code,
            idempotencyKey,
            providerChannel,
            failureReason,
            amountSdg,
          },
        });

        return {
          outcome: 'FAILED' as const,
          failureReason,
        };
      }

      const providerTxRef = this.generateProviderTxRef();
      const paidAt = new Date();
      const validUntil = new Date(paidAt.getTime() + 24 * 60 * 60 * 1000);

      await client.query(
        `UPDATE payments
         SET status = 'SUCCEEDED', provider_tx_ref = $1, completed_at = $2
         WHERE id = $3`,
        [providerTxRef, paidAt, paymentId],
      );

      await client.query(
        "UPDATE violations SET status = 'PAID' WHERE id = $1",
        [v.id],
      );

      const { receiptCode, signatureHmac } = await this.insertReceiptWithUniqueCode(
        client,
        {
          violationId: v.id,
          violationRef: v.reference_code,
          plateNumber: v.plate_number,
          paymentId,
          amountSdg,
          paidAt,
          validUntil,
        },
      );

      await this.auditService.appendAuditEvent(client, {
        eventType: 'PAYMENT_SUCCEEDED',
        actorType: 'CITIZEN',
        actorId: null,
        entityType: 'PAYMENT',
        entityId: paymentId,
        payload: {
          violationId: v.id,
          referenceCode: v.reference_code,
          receiptCode,
          providerTxRef,
          amountSdg,
        },
      });

      return {
        outcome: 'CREATED_SUCCESS' as const,
        body: {
          paymentId,
          status: 'SUCCEEDED',
          providerTxRef,
          amountSdg,
          replayed: false,
          receipt: {
            receiptCode,
            paidAt: paidAt.toISOString(),
            validUntil: validUntil.toISOString(),
            signature: signatureHmac,
            verifyUrl: this.receiptCrypto.buildVerifyUrl(receiptCode, signatureHmac),
          },
        },
      };
    });

    if (txResult.outcome === 'FAILED') {
      if (txResult.failureReason === 'PROVIDER_TIMEOUT') {
        throw new AppException(
          502,
          'PAYMENT_NETWORK_TIMEOUT',
          'انتهت مهلة الاتصال ببوابة الدفع. لم يتم خصم أي مبلغ، ويمكنك إعادة المحاولة.',
        );
      }
      throw new AppException(
        402,
        'PAYMENT_PROVIDER_DECLINED',
        'تم رفض عملية الدفع من مزود الخدمة. يرجى التحقق من الرصيد والمحاولة مرة أخرى.',
      );
    }

    return txResult;
  }

  async verifyReceipt(rcp?: string, sig?: string) {
    const receiptCode = rcp?.trim().toUpperCase();
    const signature = sig?.trim();

    if (!receiptCode || !signature) {
      return { verdict: 'TAMPERED_OR_NOT_FOUND' as const };
    }

    const cacheKey = `cache:verify:rcp:${receiptCode}`;
    let meta = await this.redis.getJson<CachedReceiptMeta>(cacheKey);

    if (!meta) {
      const res = await this.db.query<{
        receipt_code: string;
        violation_id: string;
        reference_code: string;
        plate_number: string;
        tariff_title_ar: string;
        amount_sdg: string;
        paid_at: Date;
        valid_until: Date;
        signature_hmac: string;
      }>(
        `SELECT
          r.receipt_code,
          v.id AS violation_id,
          v.reference_code,
          v.plate_number,
          t.title_ar AS tariff_title_ar,
          r.amount_sdg,
          r.paid_at,
          r.valid_until,
          r.signature_hmac
        FROM receipts r
        JOIN violations v ON v.id = r.violation_id
        JOIN tariff_catalog t ON t.id = v.tariff_id
        WHERE r.receipt_code = $1
        LIMIT 1`,
        [receiptCode],
      );

      const row = res.rows[0];
      if (!row) {
        return { verdict: 'TAMPERED_OR_NOT_FOUND' as const };
      }

      meta = {
        receiptCode: row.receipt_code,
        violationId: row.violation_id,
        violationRef: row.reference_code,
        plateNumber: row.plate_number,
        tariffTitleAr: row.tariff_title_ar,
        amountSdg: Number(row.amount_sdg),
        paidAt: row.paid_at.toISOString(),
        validUntil: row.valid_until.toISOString(),
        signatureHmac: row.signature_hmac,
      };

      await this.redis.setJson(cacheKey, meta, 300);
    }

    const sigValid = this.receiptCrypto.verifySignature(
      {
        receiptCode: meta.receiptCode,
        violationRef: meta.violationRef,
        plateNumber: meta.plateNumber,
        amountSdg: meta.amountSdg,
        paidAt: meta.paidAt,
        validUntil: meta.validUntil,
      },
      signature,
    );

    if (!sigValid) {
      return { verdict: 'TAMPERED_OR_NOT_FOUND' as const };
    }

    const live = this.receiptCrypto.computeLiveVerdict(meta.validUntil);
    const amendmentHistory = await this.getAmendmentHistory(meta.violationId);

    return {
      verdict: live.verdict,
      receiptCode: meta.receiptCode,
      violationRef: meta.violationRef,
      plateNumber: meta.plateNumber,
      tariffTitleAr: meta.tariffTitleAr,
      amountSdg: meta.amountSdg,
      paidAt: meta.paidAt,
      validUntil: meta.validUntil,
      remainingMinutes: live.remainingMinutes,
      amendmentHistory,
    };
  }

  private async insertDisputeWithUniqueCode(
    client: PoolClient,
    params: {
      violationId: string;
      reason: string;
      citizenPhone: string | null;
    },
  ): Promise<{ id: string; trackingCode: string; createdAt: Date }> {
    const year = new Date().getUTCFullYear();

    for (let attempt = 0; attempt < 5; attempt++) {
      const trackingCode = `DSP-${year}-${randomInt(100000, 1000000)}`;
      await client.query('SAVEPOINT sp_insert_dispute');
      try {
        const res = await client.query<{
          id: string;
          tracking_code: string;
          created_at: Date;
        }>(
          `INSERT INTO disputes (
            tracking_code, violation_id, reason, citizen_phone, status
          ) VALUES ($1, $2, $3, $4, 'OPEN')
          RETURNING id, tracking_code, created_at`,
          [trackingCode, params.violationId, params.reason, params.citizenPhone],
        );
        await client.query('RELEASE SAVEPOINT sp_insert_dispute');
        return {
          id: res.rows[0].id,
          trackingCode: res.rows[0].tracking_code,
          createdAt: res.rows[0].created_at,
        };
      } catch (err: unknown) {
        await client.query('ROLLBACK TO SAVEPOINT sp_insert_dispute');
        const pgErr = err as { code?: string; constraint?: string };
        if (
          pgErr.code === '23505' &&
          pgErr.constraint?.includes('tracking_code') &&
          attempt < 4
        ) {
          continue;
        }
        if (pgErr.code === '23505' && pgErr.constraint?.includes('uq_disputes')) {
          throw new AppException(
            409,
            'ACTIVE_DISPUTE_EXISTS',
            'يوجد اعتراض نشط قيد المراجعة لهذه المخالفة بالفعل.',
          );
        }
        throw err;
      }
    }

    throw new AppException(500, 'DISPUTE_CREATION_FAILED', 'تعذر إنشاء رمز تتبع للاعتراض.');
  }

  async createDispute(dto: CreateDisputeDto) {
    const refCode = normalizeReferenceCode(dto.referenceCode);
    const canonicalPlate = normalizePlate(dto.plateNumber);
    const reason = dto.reason.trim();
    const citizenPhone = dto.citizenPhone?.trim() || null;

    if (!reason) {
      throw new AppException(400, 'INVALID_DISPUTE_REASON', 'سبب الاعتراض مطلوب.');
    }

    return this.db.withTransaction(async (client) => {
      const vRes = await client.query<{ id: string; reference_code: string }>(
        `SELECT id, reference_code
         FROM violations
         WHERE reference_code = $1 AND plate_number = $2
         FOR UPDATE`,
        [refCode, canonicalPlate],
      );

      const violation = vRes.rows[0];
      if (!violation) {
        throw new AppException(
          404,
          'VIOLATION_NOT_FOUND',
          'لم يتم العثور على مخالفة مطابقة للمرجع ورقم اللوحة.',
        );
      }

      const activeRes = await client.query<{ id: string }>(
        `SELECT id
         FROM disputes
         WHERE violation_id = $1 AND status IN ('OPEN', 'UNDER_REVIEW')
         LIMIT 1`,
        [violation.id],
      );

      if (activeRes.rows.length > 0) {
        throw new AppException(
          409,
          'ACTIVE_DISPUTE_EXISTS',
          'يوجد اعتراض نشط قيد المراجعة لهذه المخالفة بالفعل.',
        );
      }

      const inserted = await this.insertDisputeWithUniqueCode(client, {
        violationId: violation.id,
        reason,
        citizenPhone,
      });

      await this.auditService.appendAuditEvent(client, {
        eventType: 'DISPUTE_CREATED',
        actorType: 'CITIZEN',
        actorId: null,
        entityType: 'DISPUTE',
        entityId: inserted.id,
        payload: {
          trackingCode: inserted.trackingCode,
          violationId: violation.id,
          referenceCode: violation.reference_code,
          status: 'OPEN',
        },
      });

      return {
        id: inserted.id,
        trackingCode: inserted.trackingCode,
        violationRef: violation.reference_code,
        status: 'OPEN',
        reason,
        createdAt: inserted.createdAt.toISOString(),
      };
    });
  }

  async trackDispute(rawTrackingCode: string, rawPlate?: string) {
    const trackingCode = normalizeReferenceCode(rawTrackingCode);
    const canonicalPlate = rawPlate ? normalizePlate(rawPlate) : '';

    if (!trackingCode || !canonicalPlate) {
      throw new AppException(
        404,
        'DISPUTE_NOT_FOUND',
        'لم يتم العثور على اعتراض مطابق لرمز التتبع ورقم اللوحة.',
      );
    }

    const res = await this.db.query<{
      tracking_code: string;
      reference_code: string;
      plate_number: string;
      tariff_title_ar: string;
      amount_snapshot_sdg: string | null;
      violation_status: string;
      status: string;
      reason: string;
      admin_response: string | null;
      reviewed_by_name: string | null;
      reviewed_at: Date | null;
      created_at: Date;
    }>(
      `SELECT
        d.tracking_code,
        v.reference_code,
        v.plate_number,
        t.title_ar AS tariff_title_ar,
        v.amount_snapshot_sdg,
        v.status AS violation_status,
        d.status,
        d.reason,
        d.admin_response,
        u.full_name AS reviewed_by_name,
        d.reviewed_at,
        d.created_at
      FROM disputes d
      JOIN violations v ON v.id = d.violation_id
      JOIN tariff_catalog t ON t.id = v.tariff_id
      LEFT JOIN users u ON u.id = d.reviewed_by
      WHERE d.tracking_code = $1 AND v.plate_number = $2
      LIMIT 1`,
      [trackingCode, canonicalPlate],
    );

    const row = res.rows[0];
    if (!row) {
      throw new AppException(
        404,
        'DISPUTE_NOT_FOUND',
        'لم يتم العثور على اعتراض مطابق لرمز التتبع ورقم اللوحة.',
      );
    }

    return {
      trackingCode: row.tracking_code,
      violationRef: row.reference_code,
      plateNumber: row.plate_number,
      tariffTitleAr: row.tariff_title_ar,
      amountSdg:
        row.amount_snapshot_sdg !== null ? Number(row.amount_snapshot_sdg) : null,
      violationStatus: row.violation_status,
      status: row.status,
      reason: row.reason,
      adminResponse: row.admin_response,
      reviewedByName: row.reviewed_by_name,
      reviewedAt: row.reviewed_at ? row.reviewed_at.toISOString() : null,
      createdAt: row.created_at.toISOString(),
    };
  }
}
