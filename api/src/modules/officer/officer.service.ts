import { Injectable } from '@nestjs/common';
import { randomInt } from 'crypto';
import { PoolClient } from 'pg';
import { AppException } from '../../common/errors/app-error';
import { normalizePlate } from '../../common/utils/plate.util';
import { DbService } from '../../database/db.service';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/auth.constants';
import { ViolationPolicy } from '../violations/violation.policy';
import { AmendPlateDto, CreateViolationDto } from './dto/officer-violations.dto';

interface TariffRow {
  id: string;
  code: string;
  title_ar: string;
  plate_scope: 'ALL' | 'PRIVATE_WHITE' | 'COMMERCIAL_GREEN';
  settlement_mode: 'INSTANT_SETTLEMENT' | 'COURT_OR_IMPOUND';
  amount_sdg: string | null;
  version: number;
  is_active: boolean;
}

interface ViolationJoinedRow {
  id: string;
  reference_code: string;
  officer_id: string;
  status: string;
  settlement_mode_snapshot: 'INSTANT_SETTLEMENT' | 'COURT_OR_IMPOUND';
  amount_snapshot_sdg: string | null;
  tariff_code: string;
  tariff_title_ar: string;
  tariff_version_snapshot: number;
  driver_name: string;
  plate_number: string;
  plate_type: 'PRIVATE_WHITE' | 'COMMERCIAL_GREEN';
  department_name_ar: string;
  issued_at: Date;
  amendment_count: number;
}

@Injectable()
export class OfficerService {
  constructor(
    private readonly db: DbService,
    private readonly auditService: AuditService,
  ) {}

  private buildCitizenPayPath(referenceCode: string, plateNumber: string): string {
    return `/pay?ref=${encodeURIComponent(referenceCode)}&plate=${encodeURIComponent(plateNumber)}`;
  }

  private mapViolationResponse(row: ViolationJoinedRow, replayed: boolean) {
    return {
      id: row.id,
      referenceCode: row.reference_code,
      status: row.status,
      settlementMode: row.settlement_mode_snapshot,
      amountSdg: row.amount_snapshot_sdg !== null ? Number(row.amount_snapshot_sdg) : null,
      tariffCode: row.tariff_code,
      tariffTitleAr: row.tariff_title_ar,
      tariffVersion: row.tariff_version_snapshot,
      driverName: row.driver_name,
      plateNumber: row.plate_number,
      plateType: row.plate_type,
      departmentNameAr: row.department_name_ar,
      issuedAt: row.issued_at.toISOString(),
      amendmentCount: row.amendment_count,
      citizenPayPath: this.buildCitizenPayPath(row.reference_code, row.plate_number),
      replayed,
    };
  }

  private async insertViolationWithGeneratedRef(
    client: PoolClient,
    params: {
      clientRequestId: string | null;
      departmentId: string;
      officerId: string;
      tariffId: string;
      tariffVersionSnapshot: number;
      settlementModeSnapshot: string;
      amountSnapshotSdg: number | null;
      driverName: string;
      plateNumber: string;
      plateType: string;
      status: string;
    },
  ): Promise<{ id: string; reference_code: string; issued_at: Date }> {
    const year = new Date().getUTCFullYear();

    for (let attempt = 0; attempt < 5; attempt++) {
      const refCode = `HT-${year}-${randomInt(100000, 1000000)}`;
      await client.query('SAVEPOINT sp_insert_violation');
      try {
        const res = await client.query<{
          id: string;
          reference_code: string;
          issued_at: Date;
        }>(
          `INSERT INTO violations (
            reference_code, client_request_id, department_id, officer_id, tariff_id,
            tariff_version_snapshot, settlement_mode_snapshot, amount_snapshot_sdg,
            driver_name, plate_number, plate_type, status
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
          RETURNING id, reference_code, issued_at`,
          [
            refCode,
            params.clientRequestId,
            params.departmentId,
            params.officerId,
            params.tariffId,
            params.tariffVersionSnapshot,
            params.settlementModeSnapshot,
            params.amountSnapshotSdg,
            params.driverName,
            params.plateNumber,
            params.plateType,
            params.status,
          ],
        );
        await client.query('RELEASE SAVEPOINT sp_insert_violation');
        return res.rows[0];
      } catch (err: unknown) {
        await client.query('ROLLBACK TO SAVEPOINT sp_insert_violation');
        const pgErr = err as { code?: string; constraint?: string };
        if (
          pgErr.code === '23505' &&
          pgErr.constraint?.includes('reference_code') &&
          attempt < 4
        ) {
          continue;
        }
        throw err;
      }
    }

    throw new AppException(500, 'REF_GENERATION_FAILED', 'تعذر توليد رقم مرجعي فريد للمخالفة.');
  }

  async createViolation(actor: AuthenticatedUser, dto: CreateViolationDto) {
    const normalizedPlate = normalizePlate(dto.plateNumber);
    if (normalizedPlate.length < 2) {
      throw new AppException(400, 'INVALID_PLATE_NUMBER', 'رقم اللوحة المدخل غير صالح.');
    }

    const driverName = dto.driverName.trim();
    if (!driverName) {
      throw new AppException(400, 'INVALID_DRIVER_NAME', 'اسم السائق مطلوب.');
    }

    const tariffCode = dto.tariffCode.trim().toUpperCase();

    return this.db.withTransaction(async (client) => {
      if (dto.clientRequestId) {
        const existingRes = await client.query<ViolationJoinedRow>(
          `SELECT
            v.id, v.reference_code, v.officer_id, v.status,
            v.settlement_mode_snapshot, v.amount_snapshot_sdg,
            t.code AS tariff_code, t.title_ar AS tariff_title_ar,
            v.tariff_version_snapshot, v.driver_name, v.plate_number,
            v.plate_type, d.name_ar AS department_name_ar,
            v.issued_at, v.amendment_count
          FROM violations v
          JOIN tariff_catalog t ON t.id = v.tariff_id
          JOIN departments d ON d.id = v.department_id
          WHERE v.client_request_id = $1
          LIMIT 1`,
          [dto.clientRequestId],
        );

        if (existingRes.rows.length > 0) {
          const existing = existingRes.rows[0];
          if (existing.officer_id !== actor.id) {
            throw new AppException(
              409,
              'CLIENT_REQUEST_ID_CONFLICT',
              'معرّف الطلب مستخدم مسبقاً من حساب آخر.',
            );
          }
          return this.mapViolationResponse(existing, true);
        }
      }

      const tariffRes = await client.query<TariffRow>(
        `SELECT id, code, title_ar, plate_scope, settlement_mode, amount_sdg, version, is_active
         FROM tariff_catalog
         WHERE code = $1
         LIMIT 1`,
        [tariffCode],
      );

      const tariff = tariffRes.rows[0];
      if (!tariff || !tariff.is_active) {
        throw new AppException(404, 'TARIFF_NOT_FOUND', 'التعريفة المختارة غير موجودة أو غير مفعلة.');
      }

      if (tariff.plate_scope !== 'ALL' && tariff.plate_scope !== dto.plateType) {
        throw new AppException(
          400,
          'TARIFF_PLATE_SCOPE_MISMATCH',
          'التعريفة المختارة لا تنطبق على فئة اللوحة المحددة.',
        );
      }

      const amountSnapshot = tariff.amount_sdg !== null ? Number(tariff.amount_sdg) : null;
      const status =
        tariff.settlement_mode === 'INSTANT_SETTLEMENT'
          ? 'UNPAID'
          : 'REFERRED_TO_COURT';

      const inserted = await this.insertViolationWithGeneratedRef(client, {
        clientRequestId: dto.clientRequestId ?? null,
        departmentId: actor.departmentId,
        officerId: actor.id,
        tariffId: tariff.id,
        tariffVersionSnapshot: tariff.version,
        settlementModeSnapshot: tariff.settlement_mode,
        amountSnapshotSdg: amountSnapshot,
        driverName,
        plateNumber: normalizedPlate,
        plateType: dto.plateType,
        status,
      });

      await this.auditService.appendAuditEvent(client, {
        eventType: 'VIOLATION_CREATED',
        actorType: 'OFFICER',
        actorId: actor.id,
        entityType: 'VIOLATION',
        entityId: inserted.id,
        payload: {
          referenceCode: inserted.reference_code,
          tariffCode: tariff.code,
          tariffVersion: tariff.version,
          settlementMode: tariff.settlement_mode,
          amountSdg: amountSnapshot,
          plateNumber: normalizedPlate,
          plateType: dto.plateType,
          status,
        },
      });

      return this.mapViolationResponse(
        {
          id: inserted.id,
          reference_code: inserted.reference_code,
          officer_id: actor.id,
          status,
          settlement_mode_snapshot: tariff.settlement_mode,
          amount_snapshot_sdg: amountSnapshot !== null ? String(amountSnapshot) : null,
          tariff_code: tariff.code,
          tariff_title_ar: tariff.title_ar,
          tariff_version_snapshot: tariff.version,
          driver_name: driverName,
          plate_number: normalizedPlate,
          plate_type: dto.plateType,
          department_name_ar: actor.departmentNameAr,
          issued_at: inserted.issued_at,
          amendment_count: 0,
        },
        false,
      );
    });
  }

  async getShiftViolations(actor: AuthenticatedUser) {
    const res = await this.db.query<{
      id: string;
      reference_code: string;
      officer_id: string;
      driver_name: string;
      plate_number: string;
      plate_type: 'PRIVATE_WHITE' | 'COMMERCIAL_GREEN';
      tariff_title_ar: string;
      settlement_mode_snapshot: 'INSTANT_SETTLEMENT' | 'COURT_OR_IMPOUND';
      amount_snapshot_sdg: string | null;
      status: string;
      amendment_count: number;
      issued_at: Date;
    }>(
      `SELECT
        v.id,
        v.reference_code,
        v.officer_id,
        v.driver_name,
        v.plate_number,
        v.plate_type,
        t.title_ar AS tariff_title_ar,
        v.settlement_mode_snapshot,
        v.amount_snapshot_sdg,
        v.status,
        v.amendment_count,
        v.issued_at
      FROM violations v
      JOIN tariff_catalog t ON t.id = v.tariff_id
      WHERE v.officer_id = $1
        AND v.issued_at >= NOW() - INTERVAL '24 hours'
      ORDER BY v.issued_at DESC`,
      [actor.id],
    );

    const now = new Date();
    let paid = 0;
    let unpaid = 0;
    let courtOrImpound = 0;
    let collectedSdg = 0;

    const items = res.rows.map((row) => {
      const amountSdg =
        row.amount_snapshot_sdg !== null ? Number(row.amount_snapshot_sdg) : null;

      if (row.status === 'PAID') {
        paid += 1;
        collectedSdg += amountSdg ?? 0;
      } else if (row.status === 'UNPAID' || row.status === 'PAYMENT_PENDING') {
        unpaid += 1;
      } else if (row.status === 'REFERRED_TO_COURT') {
        courtOrImpound += 1;
      }

      const canAmend = ViolationPolicy.canAmendPlate(
        { id: actor.id, role: actor.role },
        {
          status: row.status,
          officerId: row.officer_id,
          amendmentCount: row.amendment_count,
          issuedAt: row.issued_at,
        },
        now,
      );

      return {
        id: row.id,
        referenceCode: row.reference_code,
        driverName: row.driver_name,
        plateNumber: row.plate_number,
        plateType: row.plate_type,
        tariffTitleAr: row.tariff_title_ar,
        settlementMode: row.settlement_mode_snapshot,
        amountSdg,
        status: row.status,
        amendmentCount: row.amendment_count,
        issuedAt: row.issued_at.toISOString(),
        canAmend,
        amendExpiresAt: ViolationPolicy.getAmendExpiresAt(row.issued_at),
      };
    });

    return {
      summary: {
        total: items.length,
        paid,
        unpaid,
        courtOrImpound,
        collectedSdg,
      },
      items,
    };
  }

  async amendPlate(
    actor: AuthenticatedUser,
    violationId: string,
    dto: AmendPlateDto,
  ) {
    const newPlate = normalizePlate(dto.newPlateNumber);
    if (newPlate.length < 2) {
      throw new AppException(400, 'INVALID_PLATE_NUMBER', 'رقم اللوحة الجديد غير صالح.');
    }

    const reason = dto.reason.trim();
    if (!reason) {
      throw new AppException(400, 'INVALID_AMENDMENT_REASON', 'سبب تعديل اللوحة مطلوب.');
    }

    return this.db.withTransaction(async (client) => {
      const lockRes = await client.query<{
        id: string;
        reference_code: string;
        officer_id: string;
        plate_number: string;
        status: string;
        amendment_count: number;
        issued_at: Date;
      }>(
        `SELECT id, reference_code, officer_id, plate_number, status, amendment_count, issued_at
         FROM violations
         WHERE id = $1
         FOR UPDATE`,
        [violationId],
      );

      const violation = lockRes.rows[0];
      if (!violation) {
        throw new AppException(404, 'VIOLATION_NOT_FOUND', 'المخالفة غير موجودة.');
      }

      const now = new Date();
      const allowed = ViolationPolicy.canAmendPlate(
        { id: actor.id, role: actor.role },
        {
          status: violation.status,
          officerId: violation.officer_id,
          amendmentCount: violation.amendment_count,
          issuedAt: violation.issued_at,
        },
        now,
      );

      if (!allowed) {
        if (violation.status !== 'UNPAID') {
          throw new AppException(
            409,
            'VIOLATION_NOT_AMENDABLE',
            'لا يمكن تعديل رقم اللوحة لمخالفة مسددة أو محالة للمحكمة.',
          );
        }
        throw new AppException(
          403,
          'AMENDMENT_NOT_ALLOWED',
          'انتهت مهلة التعديل أو تم استنفاد الحد المسموح به لتعديل اللوحة.',
        );
      }

      if (newPlate === violation.plate_number) {
        throw new AppException(
          400,
          'PLATE_UNCHANGED',
          'رقم اللوحة الجديد مطابق لرقم اللوحة المسجل حالياً.',
        );
      }

      const amendRes = await client.query<{ created_at: Date }>(
        `INSERT INTO violation_amendments (
          violation_id, amended_by, old_plate_number, new_plate_number, reason
        ) VALUES ($1, $2, $3, $4, $5)
        RETURNING created_at`,
        [violation.id, actor.id, violation.plate_number, newPlate, reason],
      );

      const updateRes = await client.query<{ amendment_count: number }>(
        `UPDATE violations
         SET plate_number = $1, amendment_count = amendment_count + 1
         WHERE id = $2
         RETURNING amendment_count`,
        [newPlate, violation.id],
      );

      const newCount = updateRes.rows[0].amendment_count;

      await this.auditService.appendAuditEvent(client, {
        eventType: 'PLATE_AMENDED',
        actorType: actor.role === 'ADMIN' ? 'ADMIN' : 'OFFICER',
        actorId: actor.id,
        entityType: 'VIOLATION',
        entityId: violation.id,
        payload: {
          referenceCode: violation.reference_code,
          oldPlateNumber: violation.plate_number,
          newPlateNumber: newPlate,
          reason,
          amendmentCount: newCount,
        },
      });

      return {
        id: violation.id,
        referenceCode: violation.reference_code,
        oldPlateNumber: violation.plate_number,
        newPlateNumber: newPlate,
        amendmentCount: newCount,
        amendedAt: amendRes.rows[0].created_at.toISOString(),
      };
    });
  }
}
