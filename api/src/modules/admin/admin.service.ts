import { Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AppException } from '../../common/errors/app-error';
import { normalizePlate } from '../../common/utils/plate.util';
import { DbService } from '../../database/db.service';
import { RedisService } from '../../redis/redis.service';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/auth.constants';
import { CACHE_KEY_TARIFFS } from '../public/public.service';
import {
  AdminAuditEventsQueryDto,
  AdminDisputesQueryDto,
  AdminViolationsQueryDto,
  ReviewDisputeDto,
  UpdateTariffDto,
} from './dto/admin.dto';

export interface AnomalyItem {
  type:
    | 'EXCESSIVE_PLATE_AMENDMENTS'
    | 'DUPLICATE_VIOLATION_24H'
    | 'REPEATED_PAYMENT_FAILURES'
    | 'HIGH_UNPAID_RATIO';
  severity: 'HIGH' | 'MEDIUM';
  titleAr: string;
  descriptionAr: string;
  metadata: Record<string, unknown>;
}

@Injectable()
export class AdminService {
  constructor(
    private readonly db: DbService,
    private readonly redis: RedisService,
    private readonly auditService: AuditService,
  ) {}

  async getDashboardSummary() {
    const [totalsRes, openDisputesRes, byDeptRes, anomalies] = await Promise.all([
      this.db.query<{
        total_violations: number;
        paid_count: number;
        unpaid_count: number;
        court_count: number;
        collected_sdg: string;
      }>(`
        SELECT
          COUNT(*)::int AS total_violations,
          COUNT(*) FILTER (WHERE status = 'PAID')::int AS paid_count,
          COUNT(*) FILTER (WHERE status IN ('UNPAID', 'PAYMENT_PENDING'))::int AS unpaid_count,
          COUNT(*) FILTER (WHERE status = 'REFERRED_TO_COURT')::int AS court_count,
          COALESCE(SUM(amount_snapshot_sdg) FILTER (WHERE status = 'PAID'), 0)::bigint AS collected_sdg
        FROM violations
      `),
      this.db.query<{ open_disputes_count: number }>(`
        SELECT COUNT(*)::int AS open_disputes_count
        FROM disputes
        WHERE status IN ('OPEN', 'UNDER_REVIEW')
      `),
      this.db.query<{
        department_id: string;
        code: string;
        name_ar: string;
        total_violations: number;
        paid_count: number;
        unpaid_count: number;
        court_count: number;
        collected_sdg: string;
      }>(`
        SELECT
          d.id AS department_id,
          d.code,
          d.name_ar,
          COUNT(v.id)::int AS total_violations,
          COUNT(v.id) FILTER (WHERE v.status = 'PAID')::int AS paid_count,
          COUNT(v.id) FILTER (WHERE v.status IN ('UNPAID', 'PAYMENT_PENDING'))::int AS unpaid_count,
          COUNT(v.id) FILTER (WHERE v.status = 'REFERRED_TO_COURT')::int AS court_count,
          COALESCE(SUM(v.amount_snapshot_sdg) FILTER (WHERE v.status = 'PAID'), 0)::bigint AS collected_sdg
        FROM departments d
        LEFT JOIN violations v ON v.department_id = d.id
        WHERE d.is_active = TRUE
        GROUP BY d.id, d.code, d.name_ar
        ORDER BY d.code ASC
      `),
      this.getAnomalies(),
    ]);

    const t = totalsRes.rows[0];
    const openDisputesCount = openDisputesRes.rows[0]?.open_disputes_count ?? 0;

    return {
      totals: {
        totalViolations: t?.total_violations ?? 0,
        paidCount: t?.paid_count ?? 0,
        unpaidCount: t?.unpaid_count ?? 0,
        courtCount: t?.court_count ?? 0,
        collectedSdg: Number(t?.collected_sdg ?? 0),
        openDisputesCount,
        anomalyCount: anomalies.items.length,
      },
      byDepartment: byDeptRes.rows.map((row) => ({
        departmentId: row.department_id,
        code: row.code,
        nameAr: row.name_ar,
        totalViolations: row.total_violations,
        paidCount: row.paid_count,
        unpaidCount: row.unpaid_count,
        courtCount: row.court_count,
        collectedSdg: Number(row.collected_sdg),
      })),
    };
  }

  async getViolations(query: AdminViolationsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (query.departmentId) {
      params.push(query.departmentId);
      conditions.push(`v.department_id = $${params.length}`);
    }

    if (query.status) {
      params.push(query.status);
      conditions.push(`v.status = $${params.length}`);
    }

    if (query.search && query.search.trim().length > 0) {
      const rawSearch = query.search.trim();
      const normPlate = normalizePlate(rawSearch);
      params.push(`%${rawSearch}%`);
      const pRawIdx = params.length;
      if (normPlate && normPlate !== rawSearch) {
        params.push(`%${normPlate}%`);
        const pNormIdx = params.length;
        conditions.push(
          `(v.reference_code ILIKE $${pRawIdx} OR v.plate_number ILIKE $${pRawIdx} OR v.plate_number ILIKE $${pNormIdx} OR v.driver_name ILIKE $${pRawIdx})`,
        );
      } else {
        conditions.push(
          `(v.reference_code ILIKE $${pRawIdx} OR v.plate_number ILIKE $${pRawIdx} OR v.driver_name ILIKE $${pRawIdx})`,
        );
      }
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countSql = `SELECT COUNT(*)::int AS total FROM violations v ${whereClause}`;
    const countRes = await this.db.query<{ total: number }>(countSql, params);
    const total = countRes.rows[0]?.total ?? 0;

    const listParams = [...params, limit, offset];
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const rowsRes = await this.db.query<{
      id: string;
      reference_code: string;
      driver_name: string;
      plate_number: string;
      plate_type: string;
      tariff_title_ar: string;
      settlement_mode_snapshot: string;
      amount_snapshot_sdg: string | null;
      status: string;
      department_name_ar: string;
      officer_name: string;
      officer_badge: string;
      provider_tx_ref: string | null;
      amendment_count: number;
      issued_at: Date;
    }>(
      `SELECT
        v.id,
        v.reference_code,
        v.driver_name,
        v.plate_number,
        v.plate_type,
        t.title_ar AS tariff_title_ar,
        v.settlement_mode_snapshot,
        v.amount_snapshot_sdg,
        v.status,
        d.name_ar AS department_name_ar,
        u.full_name AS officer_name,
        u.badge_number AS officer_badge,
        p.provider_tx_ref,
        v.amendment_count,
        v.issued_at
      FROM violations v
      JOIN tariff_catalog t ON t.id = v.tariff_id
      JOIN departments d ON d.id = v.department_id
      JOIN users u ON u.id = v.officer_id
      LEFT JOIN payments p ON p.violation_id = v.id AND p.status = 'SUCCEEDED'
      ${whereClause}
      ORDER BY v.issued_at DESC
      LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      listParams,
    );

    return {
      page,
      limit,
      total,
      items: rowsRes.rows.map((row) => ({
        id: row.id,
        referenceCode: row.reference_code,
        driverName: row.driver_name,
        plateNumber: row.plate_number,
        plateType: row.plate_type,
        tariffTitleAr: row.tariff_title_ar,
        settlementMode: row.settlement_mode_snapshot,
        amountSdg:
          row.amount_snapshot_sdg !== null ? Number(row.amount_snapshot_sdg) : null,
        status: row.status,
        departmentNameAr: row.department_name_ar,
        officerName: row.officer_name,
        officerBadge: row.officer_badge,
        providerTxRef: row.provider_tx_ref,
        amendmentCount: row.amendment_count,
        issuedAt: row.issued_at.toISOString(),
      })),
    };
  }

  async updateTariff(actor: AuthenticatedUser, tariffId: string, dto: UpdateTariffDto) {
    const adminRes = await this.db.query<{ password_hash: string; is_active: boolean }>(
      'SELECT password_hash, is_active FROM users WHERE id = $1 LIMIT 1',
      [actor.id],
    );

    const adminRow = adminRes.rows[0];
    if (!adminRow || !adminRow.is_active) {
      throw new AppException(401, 'UNAUTHORIZED', 'الحساب غير نشط.');
    }

    const passwordValid = await bcrypt.compare(dto.currentPassword, adminRow.password_hash);
    if (!passwordValid) {
      throw new AppException(
        401,
        'INVALID_REAUTH_PASSWORD',
        'كلمة المرور الحالية غير صحيحة.',
      );
    }

    const updated = await this.db.withTransaction(async (client) => {
      const tariffRes = await client.query<{
        id: string;
        code: string;
        title_ar: string;
        settlement_mode: string;
        amount_sdg: string | null;
        version: number;
      }>(
        `SELECT id, code, title_ar, settlement_mode, amount_sdg, version
         FROM tariff_catalog
         WHERE id = $1
         FOR UPDATE`,
        [tariffId],
      );

      const tariff = tariffRes.rows[0];
      if (!tariff) {
        throw new AppException(404, 'TARIFF_NOT_FOUND', 'التعريفة المطلوبة غير موجودة.');
      }

      if (tariff.settlement_mode === 'COURT_OR_IMPOUND') {
        throw new AppException(
          400,
          'COURT_TARIFF_NO_AMOUNT',
          'لا يمكن تعيين مبلغ مالي لتعريفة محالة للمحكمة أو الحجز.',
        );
      }

      const oldAmount = tariff.amount_sdg !== null ? Number(tariff.amount_sdg) : null;
      const oldVersion = tariff.version;

      const updateRes = await client.query<{
        id: string;
        code: string;
        title_ar: string;
        amount_sdg: string;
        version: number;
        updated_at: Date;
      }>(
        `UPDATE tariff_catalog
         SET amount_sdg = $1,
             version = version + 1,
             updated_by = $2,
             updated_at = NOW()
         WHERE id = $3
         RETURNING id, code, title_ar, amount_sdg, version, updated_at`,
        [dto.amountSdg, actor.id, tariff.id],
      );

      const row = updateRes.rows[0];

      await this.auditService.appendAuditEvent(client, {
        eventType: 'TARIFF_UPDATED',
        actorType: 'ADMIN',
        actorId: actor.id,
        entityType: 'TARIFF',
        entityId: row.id,
        payload: {
          code: row.code,
          oldAmountSdg: oldAmount,
          newAmountSdg: Number(row.amount_sdg),
          oldVersion,
          newVersion: row.version,
        },
      });

      return row;
    });

    const cacheInvalidated = await this.redis.del(CACHE_KEY_TARIFFS);

    return {
      id: updated.id,
      code: updated.code,
      titleAr: updated.title_ar,
      amountSdg: Number(updated.amount_sdg),
      version: updated.version,
      updatedAt: updated.updated_at.toISOString(),
      cacheInvalidated,
    };
  }

  async getDisputes(query: AdminDisputesQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (query.status) {
      params.push(query.status);
      conditions.push(`d.status = $${params.length}`);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRes = await this.db.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM disputes d ${whereClause}`,
      params,
    );
    const total = countRes.rows[0]?.total ?? 0;

    const listParams = [...params, limit, offset];
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const rowsRes = await this.db.query<{
      id: string;
      tracking_code: string;
      reference_code: string;
      plate_number: string;
      driver_name: string;
      tariff_title_ar: string;
      amount_snapshot_sdg: string | null;
      violation_status: string;
      reason: string;
      citizen_phone: string | null;
      status: string;
      admin_response: string | null;
      reviewed_by_name: string | null;
      reviewed_at: Date | null;
      created_at: Date;
    }>(
      `SELECT
        d.id,
        d.tracking_code,
        v.reference_code,
        v.plate_number,
        v.driver_name,
        t.title_ar AS tariff_title_ar,
        v.amount_snapshot_sdg,
        v.status AS violation_status,
        d.reason,
        d.citizen_phone,
        d.status,
        d.admin_response,
        u.full_name AS reviewed_by_name,
        d.reviewed_at,
        d.created_at
      FROM disputes d
      JOIN violations v ON v.id = d.violation_id
      JOIN tariff_catalog t ON t.id = v.tariff_id
      LEFT JOIN users u ON u.id = d.reviewed_by
      ${whereClause}
      ORDER BY d.created_at DESC
      LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      listParams,
    );

    return {
      page,
      limit,
      total,
      items: rowsRes.rows.map((row) => ({
        id: row.id,
        trackingCode: row.tracking_code,
        violationRef: row.reference_code,
        plateNumber: row.plate_number,
        driverName: row.driver_name,
        tariffTitleAr: row.tariff_title_ar,
        amountSdg:
          row.amount_snapshot_sdg !== null ? Number(row.amount_snapshot_sdg) : null,
        violationStatus: row.violation_status,
        reason: row.reason,
        citizenPhone: row.citizen_phone,
        status: row.status,
        adminResponse: row.admin_response,
        reviewedByName: row.reviewed_by_name,
        reviewedAt: row.reviewed_at ? row.reviewed_at.toISOString() : null,
        createdAt: row.created_at.toISOString(),
      })),
    };
  }

  async reviewDispute(
    actor: AuthenticatedUser,
    disputeId: string,
    dto: ReviewDisputeDto,
  ) {
    return this.db.withTransaction(async (client) => {
      const disputeRes = await client.query<{
        id: string;
        tracking_code: string;
        violation_id: string;
        status: string;
        admin_response: string | null;
      }>(
        `SELECT id, tracking_code, violation_id, status, admin_response
         FROM disputes
         WHERE id = $1
         FOR UPDATE`,
        [disputeId],
      );

      const dispute = disputeRes.rows[0];
      if (!dispute) {
        throw new AppException(404, 'DISPUTE_NOT_FOUND', 'الاعتراض المطلوب غير موجود.');
      }

      if (dispute.status === 'APPROVED' || dispute.status === 'REJECTED') {
        throw new AppException(
          409,
          'DISPUTE_ALREADY_FINALIZED',
          'تم البت في هذا الاعتراض مسبقاً ولا يمكن تغيير حالته.',
        );
      }

      if (dispute.status === 'UNDER_REVIEW' && dto.status === 'UNDER_REVIEW') {
        throw new AppException(
          409,
          'DISPUTE_INVALID_TRANSITION',
          'الاعتراض قيد المراجعة بالفعل.',
        );
      }

      const trimmedResponse = dto.adminResponse?.trim() || null;

      if (dto.status === 'APPROVED' || dto.status === 'REJECTED') {
        if (!trimmedResponse) {
          throw new AppException(
            400,
            'ADMIN_RESPONSE_REQUIRED',
            'يجب كتابة رد الإدارة عند اعتماد أو رفض الاعتراض.',
          );
        }
      }

      const isFinalDecision = dto.status === 'APPROVED' || dto.status === 'REJECTED';

      const updateRes = await client.query<{
        id: string;
        tracking_code: string;
        violation_id: string;
        status: string;
        admin_response: string | null;
        reviewed_by: string | null;
        reviewed_at: Date | null;
      }>(
        `UPDATE disputes
         SET status = $1,
             admin_response = $2,
             reviewed_by = $3,
             reviewed_at = $4
         WHERE id = $5
         RETURNING id, tracking_code, violation_id, status, admin_response, reviewed_by, reviewed_at`,
        [
          dto.status,
          isFinalDecision ? trimmedResponse : (trimmedResponse ?? dispute.admin_response),
          isFinalDecision ? actor.id : null,
          isFinalDecision ? new Date() : null,
          dispute.id,
        ],
      );

      const updated = updateRes.rows[0];

      await this.auditService.appendAuditEvent(client, {
        eventType: 'DISPUTE_REVIEWED',
        actorType: 'ADMIN',
        actorId: actor.id,
        entityType: 'DISPUTE',
        entityId: updated.id,
        payload: {
          trackingCode: updated.tracking_code,
          violationId: updated.violation_id,
          previousStatus: dispute.status,
          newStatus: updated.status,
          adminResponse: updated.admin_response,
        },
      });

      return {
        id: updated.id,
        trackingCode: updated.tracking_code,
        violationId: updated.violation_id,
        status: updated.status,
        adminResponse: updated.admin_response,
        reviewedByName: isFinalDecision ? actor.fullName : null,
        reviewedAt: updated.reviewed_at ? updated.reviewed_at.toISOString() : null,
      };
    });
  }

  async getAnomalies() {
    const [amendmentsRes, duplicatesRes, paymentFailuresRes, unpaidRatioRes] =
      await Promise.all([
        this.db.query<{
          officer_id: string;
          badge_number: string;
          full_name: string;
          amendment_count: number;
        }>(`
          SELECT
            u.id AS officer_id,
            u.badge_number,
            u.full_name,
            COUNT(*)::int AS amendment_count
          FROM violation_amendments va
          JOIN users u ON u.id = va.amended_by
          WHERE va.created_at >= NOW() - INTERVAL '24 hours'
            AND u.role = 'OFFICER'
          GROUP BY u.id, u.badge_number, u.full_name
          HAVING COUNT(*) >= 2
          ORDER BY amendment_count DESC
        `),
        this.db.query<{
          plate_number: string;
          tariff_id: string;
          tariff_code: string;
          tariff_title_ar: string;
          occurrence_count: number;
          reference_codes: string[];
          first_issued_at: Date;
          last_issued_at: Date;
        }>(`
          SELECT
            v.plate_number,
            v.tariff_id,
            t.code AS tariff_code,
            t.title_ar AS tariff_title_ar,
            COUNT(*)::int AS occurrence_count,
            ARRAY_AGG(v.reference_code ORDER BY v.issued_at ASC) AS reference_codes,
            MIN(v.issued_at) AS first_issued_at,
            MAX(v.issued_at) AS last_issued_at
          FROM violations v
          JOIN tariff_catalog t ON t.id = v.tariff_id
          WHERE v.issued_at >= NOW() - INTERVAL '24 hours'
          GROUP BY v.plate_number, v.tariff_id, t.code, t.title_ar
          HAVING COUNT(*) >= 2
          ORDER BY occurrence_count DESC, last_issued_at DESC
        `),
        this.db.query<{
          violation_id: string;
          reference_code: string;
          plate_number: string;
          failed_count: number;
          last_failed_at: Date | null;
        }>(`
          SELECT
            v.id AS violation_id,
            v.reference_code,
            v.plate_number,
            COUNT(*)::int AS failed_count,
            MAX(p.completed_at) AS last_failed_at
          FROM payments p
          JOIN violations v ON v.id = p.violation_id
          WHERE p.status = 'FAILED'
          GROUP BY v.id, v.reference_code, v.plate_number
          HAVING COUNT(*) >= 2
          ORDER BY failed_count DESC
        `),
        this.db.query<{
          officer_id: string;
          badge_number: string;
          full_name: string;
          total_instant: number;
          unpaid_count: number;
        }>(`
          SELECT
            u.id AS officer_id,
            u.badge_number,
            u.full_name,
            COUNT(*)::int AS total_instant,
            COUNT(*) FILTER (WHERE v.status IN ('UNPAID', 'PAYMENT_PENDING'))::int AS unpaid_count
          FROM violations v
          JOIN users u ON u.id = v.officer_id
          WHERE v.settlement_mode_snapshot = 'INSTANT_SETTLEMENT'
          GROUP BY u.id, u.badge_number, u.full_name
          HAVING COUNT(*) >= 3
            AND (COUNT(*) FILTER (WHERE v.status IN ('UNPAID', 'PAYMENT_PENDING'))::float / COUNT(*)::float) >= 0.7
          ORDER BY unpaid_count DESC
        `),
      ]);

    const items: AnomalyItem[] = [];

    for (const row of amendmentsRes.rows) {
      items.push({
        type: 'EXCESSIVE_PLATE_AMENDMENTS',
        severity: 'HIGH',
        titleAr: 'تعديلات متكررة على أرقام اللوحات',
        descriptionAr: `قام الضابط ${row.full_name} (${row.badge_number}) بإجراء ${row.amendment_count} تعديلات على أرقام اللوحات خلال آخر 24 ساعة.`,
        metadata: {
          officerId: row.officer_id,
          badgeNumber: row.badge_number,
          fullName: row.full_name,
          amendmentCount: row.amendment_count,
        },
      });
    }

    for (const row of duplicatesRes.rows) {
      items.push({
        type: 'DUPLICATE_VIOLATION_24H',
        severity: 'MEDIUM',
        titleAr: 'مخالفة متكررة لنفس المركبة خلال 24 ساعة',
        descriptionAr: `تم تسجيل مخالفة (${row.tariff_title_ar}) للوحة ${row.plate_number} عدد ${row.occurrence_count} مرات خلال 24 ساعة.`,
        metadata: {
          plateNumber: row.plate_number,
          tariffId: row.tariff_id,
          tariffCode: row.tariff_code,
          tariffTitleAr: row.tariff_title_ar,
          count: row.occurrence_count,
          referenceCodes: row.reference_codes,
          firstIssuedAt: row.first_issued_at.toISOString(),
          lastIssuedAt: row.last_issued_at.toISOString(),
        },
      });
    }

    for (const row of paymentFailuresRes.rows) {
      items.push({
        type: 'REPEATED_PAYMENT_FAILURES',
        severity: 'HIGH',
        titleAr: 'محاولات سداد فاشلة متكررة',
        descriptionAr: `سُجلت ${row.failed_count} محاولات دفع فاشلة على المخالفة ${row.reference_code} للوحة ${row.plate_number}.`,
        metadata: {
          violationId: row.violation_id,
          referenceCode: row.reference_code,
          plateNumber: row.plate_number,
          failedCount: row.failed_count,
          lastFailedAt: row.last_failed_at ? row.last_failed_at.toISOString() : null,
        },
      });
    }

    for (const row of unpaidRatioRes.rows) {
      const ratioPercent = Math.round((row.unpaid_count / row.total_instant) * 100);
      items.push({
        type: 'HIGH_UNPAID_RATIO',
        severity: 'MEDIUM',
        titleAr: 'ارتفاع نسبة المخالفات غير المسددة للضابط',
        descriptionAr: `نسبة المخالفات الفورية غير المسددة للضابط ${row.full_name} (${row.badge_number}) بلغت ${ratioPercent}% (${row.unpaid_count} من ${row.total_instant}).`,
        metadata: {
          officerId: row.officer_id,
          badgeNumber: row.badge_number,
          fullName: row.full_name,
          totalInstant: row.total_instant,
          unpaidCount: row.unpaid_count,
          unpaidRatioPercent: ratioPercent,
        },
      });
    }

    return {
      generatedAt: new Date().toISOString(),
      items,
    };
  }

  async getAuditEvents(query: AdminAuditEventsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (query.entityType && query.entityType.trim().length > 0) {
      params.push(query.entityType.trim().toUpperCase());
      conditions.push(`entity_type = $${params.length}`);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRes = await this.db.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM audit_events ${whereClause}`,
      params,
    );
    const total = countRes.rows[0]?.total ?? 0;

    const listParams = [...params, limit, offset];
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const rowsRes = await this.db.query<{
      seq: string;
      event_type: string;
      actor_type: string;
      actor_id: string | null;
      entity_type: string;
      entity_id: string;
      payload: Record<string, unknown>;
      prev_hash: string;
      current_hash: string;
      created_at: Date;
    }>(
      `SELECT
        seq, event_type, actor_type, actor_id, entity_type, entity_id,
        payload, prev_hash, current_hash, created_at
      FROM audit_events
      ${whereClause}
      ORDER BY seq DESC
      LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      listParams,
    );

    return {
      page,
      limit,
      total,
      items: rowsRes.rows.map((row) => ({
        seq: Number(row.seq),
        eventType: row.event_type,
        actorType: row.actor_type,
        actorId: row.actor_id,
        entityType: row.entity_type,
        entityId: row.entity_id,
        payload: row.payload,
        prevHash: row.prev_hash,
        currentHash: row.current_hash,
        createdAt: row.created_at.toISOString(),
      })),
    };
  }

  async verifyAuditChain() {
    return this.auditService.verifyAuditChain();
  }
}
