import { ParseSafeIdPipe } from '../../common/utils/safe-integer';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';

import { PopulationReviewService } from '../services/population-review.service';
import { PopulationService } from '../services/population.service';
import { CreatePopulationDto } from '../dto/create-population.dto';
import { ListPopulationQueryDto } from '../dto/list-population-query.dto';
import { PopulationVersionQueryDto } from '../dto/population-version-query.dto';
import { ReopenPopulationDto } from '../dto/reopen-population.dto';
import { UpdatePopulationDto } from '../dto/update-population.dto';
import { UpdatePopulationStatusDto } from '../dto/update-population-status.dto';
import { Roles } from '../../common/auth/roles.decorator';
import { Role } from '../../common/auth/role.enum';

type AuthenticatedRequest = { user: { id: string } };

@Controller('api/v1/villages/:villageId/population')
export class PopulationController {
  constructor(
    private readonly populationService: PopulationService,
    private readonly reviewService: PopulationReviewService,
  ) {}

  @Get()
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findAll(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Query() query: ListPopulationQueryDto,
  ) {
    return this.populationService.findAll(Number(villageId), query, query.dataStatus);
  }

  @Post()
  @Roles(Role.ADMIN, Role.EDITOR)
  create(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Body() dto: CreatePopulationDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.populationService.create(Number(villageId), dto, request.user.id);
  }

  @Put(':id')
  @Roles(Role.ADMIN, Role.EDITOR)
  update(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Param('id', ParseSafeIdPipe) id: string | number,
    @Body() dto: UpdatePopulationDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.populationService.update(Number(villageId), Number(id), dto, request.user.id);
  }

  // Verify or reject. Reviewer independence (D8) is enforced in the service.
  @Patch(':id/status')
  @Roles(Role.ADMIN, Role.VERIFIER)
  updateStatus(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Param('id', ParseSafeIdPipe) id: string | number,
    @Body() dto: UpdatePopulationStatusDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.reviewService.changeStatus(
      Number(villageId),
      Number(id),
      dto,
      request.user.id,
    );
  }

  @Post(':id/reopen')
  @Roles(Role.ADMIN, Role.VERIFIER)
  @HttpCode(HttpStatus.OK)
  reopen(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Param('id', ParseSafeIdPipe) id: string | number,
    @Body() dto: ReopenPopulationDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.reviewService.reopen(Number(villageId), Number(id), dto, request.user.id);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @HttpCode(204)
  async delete(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Param('id', ParseSafeIdPipe) id: string | number,
    @Query() query: PopulationVersionQueryDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    await this.populationService.delete(
      Number(villageId),
      Number(id),
      query.version,
      request.user.id,
    );
  }
}
