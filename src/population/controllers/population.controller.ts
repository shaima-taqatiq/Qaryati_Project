import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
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
    @Param('villageId', ParseIntPipe) villageId: number,
    @Query() query: ListPopulationQueryDto,
  ) {
    return this.populationService.findAll(villageId, query, query.dataStatus);
  }

  @Post()
  @Roles(Role.ADMIN, Role.EDITOR)
  create(
    @Param('villageId', ParseIntPipe) villageId: number,
    @Body() dto: CreatePopulationDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.populationService.create(villageId, dto, request.user.id);
  }

  @Put(':id')
  @Roles(Role.ADMIN, Role.EDITOR)
  update(
    @Param('villageId', ParseIntPipe) villageId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePopulationDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.populationService.update(villageId, id, dto, request.user.id);
  }

  // Verify or reject. Reviewer independence (D8) is enforced in the service.
  @Patch(':id/status')
  @Roles(Role.ADMIN, Role.VERIFIER)
  updateStatus(
    @Param('villageId', ParseIntPipe) villageId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePopulationStatusDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.reviewService.changeStatus(
      villageId,
      id,
      dto,
      request.user.id,
    );
  }

  @Post(':id/reopen')
  @Roles(Role.ADMIN, Role.VERIFIER)
  @HttpCode(HttpStatus.OK)
  reopen(
    @Param('villageId', ParseIntPipe) villageId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReopenPopulationDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.reviewService.reopen(villageId, id, dto, request.user.id);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @HttpCode(204)
  async delete(
    @Param('villageId', ParseIntPipe) villageId: number,
    @Param('id', ParseIntPipe) id: number,
    @Query() query: PopulationVersionQueryDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    await this.populationService.delete(
      villageId,
      id,
      query.version,
      request.user.id,
    );
  }
}
