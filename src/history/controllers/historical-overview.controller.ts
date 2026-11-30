import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import { Role } from '../../common/auth/role.enum';
import { Roles } from '../../common/auth/roles.decorator';
import { ParseSafeIdPipe } from '../../common/utils/safe-integer';
import { PutHistoricalOverviewDto, UpdateHistoryStatusDto } from '../dto/history.dto';
import { HistoricalOverviewService } from '../services/historical-overview.service';

type AuthenticatedRequest = { user: { id: string } };

@Controller('api/v1/villages/:villageId/history/overview')
export class HistoricalOverviewController {
  constructor(private readonly overviewService: HistoricalOverviewService) {}

  @Get()
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  get(@Param('villageId', ParseSafeIdPipe) villageId: string | number) {
    return this.overviewService.get(Number(villageId));
  }

  // 201 when this request created the overview, 200 when it replaced it.
  @Put()
  @Roles(Role.ADMIN, Role.EDITOR)
  async put(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Body() dto: PutHistoricalOverviewDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { created, overview } = await this.overviewService.put(
      Number(villageId),
      dto,
      request.user.id,
    );
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);

    return overview;
  }

  // Review decision. Reviewer independence is enforced in the service.
  @Patch('status')
  @Roles(Role.ADMIN, Role.VERIFIER)
  updateStatus(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Body() dto: UpdateHistoryStatusDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.overviewService.changeStatus(Number(villageId), dto, request.user.id);
  }
}
