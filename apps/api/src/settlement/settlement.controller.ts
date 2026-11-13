import { Body, Controller, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { SettlementService } from './settlement.service';
import { UploadSettlementDto } from './dto/upload-settlement.dto';
import { Provider } from './providers';

@ApiTags('Settlement Files')
@ApiSecurity('api-key')
@Controller('settlement-files')
export class SettlementController {
  constructor(private readonly settlements: SettlementService) {}

  @ApiOperation({
    summary: '[API_KEY] Upload a settlement file',
    description: 'stores the file and queues a reconciliation run. the same file uploaded twice returns the first run.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['provider', 'file'],
      properties: {
        provider: { type: 'string', enum: Object.values(Provider) },
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 200 * 1024 * 1024 } }))
  @Post()
  upload(@Body() dto: UploadSettlementDto, @UploadedFile() file?: Express.Multer.File) {
    return this.settlements.upload(dto, file);
  }
}
