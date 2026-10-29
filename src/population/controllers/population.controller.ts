import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';

import { PopulationService } from '../services/population.service';
import { CreatePopulationDto } from '../dto/create-population.dto';
import { UpdatePopulationDto } from '../dto/update-population.dto';
import { PageQueryDto } from '../../common/dto/page-query.dto';
import { DataStatus } from '../../common/verification/data-status.enum';
import { Roles } from '../../common/auth/roles.decorator';
import { Role } from '../../common/auth/role.enum';

type AuthenticatedRequest = { user: { id: string } };

@Controller('api/v1/villages/:villageId/population')
export class PopulationController {
  constructor(private readonly populationService: PopulationService) {}

  @Get()
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findAll(
    @Param('villageId', ParseIntPipe) villageId: number,
    @Query() query: PageQueryDto,
    @Query('dataStatus') dataStatus?: DataStatus,
  ) {
    return this.populationService.findAll(villageId, query, dataStatus);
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

  @Delete(':id')
  @Roles(Role.ADMIN)
  @HttpCode(204)
  async delete(
    @Param('villageId', ParseIntPipe) villageId: number,
    @Param('id', ParseIntPipe) id: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    await this.populationService.delete(villageId, id, request.user.id);
  }
}
