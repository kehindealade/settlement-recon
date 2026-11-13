import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { RunService } from './run.service';
import { ListRunsDto } from './dto/list-runs.dto';
import { ListBreaksDto } from './dto/list-breaks.dto';
import { ResolveBreakDto } from './dto/resolve-break.dto';

@ApiTags('Reconciliation Runs')
@ApiSecurity('api-key')
@Controller()
export class RunController {
  constructor(private readonly runs: RunService) {}

  @ApiOperation({
    summary: '[API_KEY] List runs',
    description: 'lists reconciliation runs, newest first.',
  })
  @Get('runs')
  findAll(@Query() dto: ListRunsDto) {
    return this.runs.findAll(dto);
  }

  @ApiOperation({
    summary: '[API_KEY] Get a run',
    description: 'status, totals per break type, batch progress and duration.',
  })
  @Get('runs/:id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.runs.findOne(id);
  }

  @ApiOperation({
    summary: '[API_KEY] List breaks for a run',
    description: 'filter by break type and open or resolved, paginated.',
  })
  @Get('runs/:id/breaks')
  findBreaks(@Param('id', ParseUUIDPipe) id: string, @Query() dto: ListBreaksDto) {
    return this.runs.findBreaks(id, dto);
  }

  @ApiOperation({
    summary: '[API_KEY] Resolve a break',
    description: 'marks an open break as resolved with a note.',
  })
  @Post('breaks/:id/resolve')
  resolve(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ResolveBreakDto) {
    return this.runs.resolve(id, dto);
  }
}
