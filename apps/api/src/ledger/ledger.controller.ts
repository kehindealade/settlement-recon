import { Controller, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { LedgerService } from './ledger.service';

@ApiTags('Ledger')
@ApiSecurity('api-key')
@Controller('ledger')
export class LedgerController {
  constructor(private readonly ledger: LedgerService) {}

  @ApiOperation({
    summary: '[API_KEY] Import ledger entries',
    description: 'csv with reference,provider,amount,currency,transaction_date. one bad row rejects the whole file.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } },
  })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 200 * 1024 * 1024 } }))
  @Post('import')
  import(@UploadedFile() file?: Express.Multer.File) {
    return this.ledger.import(file);
  }
}
