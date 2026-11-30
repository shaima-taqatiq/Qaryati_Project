import { ParseSafeIdPipe } from '../../common/utils/safe-integer';
import {
  Body,
  Controller,
  Get,
  Param,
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
import { Roles } from '../../common/auth/roles.decorator';
import { ListNameOriginsQueryDto } from '../dto/name-origins/list-name-origins-query.dto';
import { Role } from '../../common/auth/role.enum';

@Controller('api/v1/villages/:villageId/name-origins')
export class NameOriginController {
  constructor(private readonly nameOriginService: NameOriginService) {}

  @Get()
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findAll(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Query() query: ListNameOriginsQueryDto,
  ) {
    const { dataStatus, ...pagination } = query;

    return this.nameOriginService.findAll(
      Number(villageId),
      pagination,
      dataStatus,
    );
  }

  @Post()
  @Roles(Role.ADMIN, Role.EDITOR)
  async create(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Body() dto: CreateNameOriginDto,
    @Req() request: { user: { id: string } },
    @Res({ passthrough: true }) response: Response,
  ) {
    const origin = await this.nameOriginService.create(
      Number(villageId),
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
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Param('id', ParseSafeIdPipe) id: string | number,
    @Body() dto: UpdateNameOriginDto,
    @Req() request: { user: { id: string } },
  ) {
    return this.nameOriginService.update(
      Number(villageId),
      Number(id),
      dto,
      request.user.id,
    );
  }
}
