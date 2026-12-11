import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { PoolClient } from 'pg';
import { canonicalJson } from '../../common/utils/canonical-json.util';
import { DbService } from '../../database/db.service';

export type AuditActorType = 'OFFICER' | 'CITIZEN' | 'ADMIN' | 'SYSTEM';

export interface AppendAuditEventInput {
  eventType: string;
  actorType: AuditActorType;
  actorId: string | null;
  entityType: string;
  entityId: string;
  payload: Record<string, unknown>;
}

export interface AuditEventRow {
  seq: string;
  event_type: string;
  actor_type: AuditActorType;
  actor_id: string | null;
  entity_type: string;
  entity_id: string;
  payload: Record<string, unknown>;
  prev_hash: string;
  current_hash: string;
  created_at: Date;
}

export interface AuditChainVerificationResult {
  intact: boolean;
  checkedCount: number;
  brokenAtSeq: number | null;
}

@Injectable()
export class AuditService {
  constructor(private readonly db: DbService) {}

  async appendAuditEvent(
    client: PoolClient,
    input: AppendAuditEventInput,
  ): Promise<AuditEventRow> {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('audit_events_chain'))");

    const latestRes = await client.query<{ seq: string; current_hash: string }>(
      'SELECT seq, current_hash FROM audit_events ORDER BY seq DESC LIMIT 1',
    );

    const prevHash =
      latestRes.rows.length > 0 ? latestRes.rows[0].current_hash : '0'.repeat(64);

    const seqRes = await client.query<{ next_seq: string }>(
      "SELECT nextval(pg_get_serial_sequence('audit_events', 'seq')) AS next_seq",
    );
    const seq = seqRes.rows[0].next_seq;

    const canonicalPayloadStr = canonicalJson(input.payload);
    const preimage = `${seq}|${input.eventType}|${input.entityId}|${canonicalPayloadStr}|${prevHash}`;
    const currentHash = createHash('sha256').update(preimage).digest('hex');

    const insertRes = await client.query<AuditEventRow>(
      `INSERT INTO audit_events (
        seq, event_type, actor_type, actor_id, entity_type, entity_id, payload, prev_hash, current_hash
      ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
      RETURNING seq, event_type, actor_type, actor_id, entity_type, entity_id, payload, prev_hash, current_hash, created_at`,
      [
        seq,
        input.eventType,
        input.actorType,
        input.actorId,
        input.entityType,
        input.entityId,
        canonicalPayloadStr,
        prevHash,
        currentHash,
      ],
    );

    return insertRes.rows[0];
  }

  async verifyAuditChain(): Promise<AuditChainVerificationResult> {
    const res = await this.db.query<{
      seq: string;
      event_type: string;
      entity_id: string;
      payload: unknown;
      prev_hash: string;
      current_hash: string;
    }>(
      'SELECT seq, event_type, entity_id, payload, prev_hash, current_hash FROM audit_events ORDER BY seq ASC',
    );

    let expectedPrevHash = '0'.repeat(64);
    let brokenAtSeq: number | null = null;

    for (const row of res.rows) {
      const seqNum = Number(row.seq);
      const canonicalPayloadStr = canonicalJson(row.payload);
      const preimage = `${row.seq}|${row.event_type}|${row.entity_id}|${canonicalPayloadStr}|${row.prev_hash}`;
      const expectedHash = createHash('sha256').update(preimage).digest('hex');

      if (
        brokenAtSeq === null &&
        (row.prev_hash !== expectedPrevHash || row.current_hash !== expectedHash)
      ) {
        brokenAtSeq = seqNum;
      }

      expectedPrevHash = row.current_hash;
    }

    return {
      intact: brokenAtSeq === null,
      checkedCount: res.rows.length,
      brokenAtSeq,
    };
  }
}
