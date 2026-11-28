import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import { NameOriginService } from '../services/name-origins/name-origin.service';
import { CreateNameOriginDto } from '../dto/name-origins/create-name-origin.dto';
import { UpdateNameOriginDto } from '../dto/name-origins/update-name-origin.dto';
import { PageQueryDto } from '../../common/dto/page-query.dto';
import { DataStatus } from '../../common/verification/data-status.enum';
import { Roles } from '../../common/auth/roles.decorator';
import { Role } from '../../common/auth/role.enum';

@Controller('api/v1/villages/:villageId/name-origins')
export class NameOriginController {
  constructor(private readonly nameOriginService: NameOriginService) {}

  @Get()
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findAll(
    @Param('villageId', ParseIntPipe) villageId: number,
    @Query() query: PageQueryDto,
    @Query('dataStatus') dataStatus?: DataStatus,
  ) {
    return this.nameOriginService.findAll(villageId, query, dataStatus);
  }

  @Post()
  @Roles(Role.ADMIN, Role.EDITOR)
  async create(
    @Param('villageId', ParseIntPipe) villageId: number,
    @Body() dto: CreateNameOriginDto,
    @Req() request: { user: { id: string } },
    @Res({ passthrough: true }) response: Response,
  ) {
    const origin = await this.nameOriginService.create(
      villageId,
      dto,
      request.user.id,
    );

    response.setHeader(
      'Location',
      `/api/v1/villages/${villageId}/name-origins/${origin.id}`,
    );

    return origin;
  }

  @Put(':id')
  @Roles(Role.ADMIN, Role.EDITOR)
  update(
    @Param('villageId', ParseIntPipe) villageId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateNameOriginDto,
    @Req() request: { user: { id: string } },
  ) {
    return this.nameOriginService.update(
      villageId,
      id,
      dto,
      request.user.id,
    );
  }
}
