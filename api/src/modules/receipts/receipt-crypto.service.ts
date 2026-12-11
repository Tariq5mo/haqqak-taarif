import { Inject, Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { normalizePlate } from '../../common/utils/plate.util';
import { ENV_CONFIG } from '../../config/config.module';
import { EnvConfig } from '../../config/env';

export interface ReceiptSignaturePayload {
  receiptCode: string;
  violationRef: string;
  plateNumber: string;
  amountSdg: number | string;
  paidAt: Date | string;
  validUntil: Date | string;
}

export type ReceiptVerdict = 'VALID_ACTIVE' | 'VALID_EXPIRED_GRACE' | 'TAMPERED_OR_NOT_FOUND';

@Injectable()
export class ReceiptCryptoService {
  constructor(@Inject(ENV_CONFIG) private readonly env: EnvConfig) {}

  buildPayload(input: ReceiptSignaturePayload): string {
    const canonicalPlate = normalizePlate(input.plateNumber);
    const amountSdg = Number(input.amountSdg);
    const paidAtIso = new Date(input.paidAt).toISOString();
    const validUntilIso = new Date(input.validUntil).toISOString();

    return `v1\n${input.receiptCode}\n${input.violationRef}\n${canonicalPlate}\n${amountSdg}\n${paidAtIso}\n${validUntilIso}`;
  }

  signReceipt(input: ReceiptSignaturePayload): string {
    const payload = this.buildPayload(input);
    return createHmac('sha256', this.env.receiptSigningSecret)
      .update(payload)
      .digest('hex');
  }

  verifySignature(input: ReceiptSignaturePayload, providedSig: string): boolean {
    if (!/^[a-f0-9]{64}$/i.test(providedSig)) {
      return false;
    }

    const expectedHex = this.signReceipt(input);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const providedBuf = Buffer.from(providedSig.toLowerCase(), 'hex');

    if (expectedBuf.length !== providedBuf.length) {
      return false;
    }

    return timingSafeEqual(expectedBuf, providedBuf);
  }

  computeLiveVerdict(
    validUntil: Date | string,
    now: Date = new Date(),
  ): { verdict: 'VALID_ACTIVE' | 'VALID_EXPIRED_GRACE'; remainingMinutes: number } {
    const validUntilMs = new Date(validUntil).getTime();
    const nowMs = now.getTime();

    if (nowMs <= validUntilMs) {
      const remainingMinutes =
        nowMs === validUntilMs ? 0 : Math.ceil((validUntilMs - nowMs) / 60000);
      return {
        verdict: 'VALID_ACTIVE',
        remainingMinutes,
      };
    }

    return {
      verdict: 'VALID_EXPIRED_GRACE',
      remainingMinutes: 0,
    };
  }

  buildVerifyUrl(receiptCode: string, signature: string): string {
    const base = this.env.frontendBaseUrl.replace(/\/+$/, '');
    return `${base}/verify?rcp=${encodeURIComponent(receiptCode)}&sig=${encodeURIComponent(signature)}`;
  }
}
