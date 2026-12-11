import { Global, Module } from '@nestjs/common';
import { ReceiptCryptoService } from './receipt-crypto.service';

@Global()
@Module({
  providers: [ReceiptCryptoService],
  exports: [ReceiptCryptoService],
})
export class ReceiptsModule {}
