import { ParseSafeIdPipe } from '../../common/utils/safe-integer';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import { VillageNameService } from '../services/names/village-name.service';
import { CreateVillageNameDto } from '../dto/names/create-village-name.dto';
import { UpdateVillageNameDto } from '../dto/names/update-village-name.dto';
import { DeleteVillageNameQueryDto } from '../dto/names/delete-village-name-query.dto';
import { Roles } from '../../common/auth/roles.decorator';
import { ListVillageNamesQueryDto } from '../dto/names/list-village-names-query.dto';
import { Role } from '../../common/auth/role.enum';

@Controller('api/v1/villages/:villageId/names')
export class VillageNameController {
  constructor(private readonly villageNameService: VillageNameService) {}

  @Get()
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findAll(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Query() query: ListVillageNamesQueryDto,
  ) {
    const { nameType, dataStatus, ...pagination } = query;

    return this.villageNameService.findAll(
      Number(villageId),
      pagination,
      nameType,
      dataStatus,
    );
  }

  @Post()
  @Roles(Role.ADMIN, Role.EDITOR)
  async create(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Body() dto: CreateVillageNameDto,
    @Req() request: { user: { id: string } },
    @Res({ passthrough: true }) response: Response,
  ) {
    const name = await this.villageNameService.create(
      Number(villageId),
      dto,
      request.user.id,
    );
    response.setHeader(
      'Location',
      `/api/v1/villages/${villageId}/names/${name.id}`,
    );
    return name;
  }

  @Put(':nameId')
  @Roles(Role.ADMIN, Role.EDITOR)
  update(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Param('nameId', ParseSafeIdPipe) nameId: string | number,
    @Body() dto: UpdateVillageNameDto,
    @Req() request: { user: { id: string } },
  ) {
    return this.villageNameService.update(
      Number(villageId),
      Number(nameId),
      dto,
      request.user.id,
    );
  }

  @Delete(':nameId')
  @Roles(Role.ADMIN)
  @HttpCode(204)
  async delete(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Param('nameId', ParseSafeIdPipe) nameId: string | number,
    @Query() query: DeleteVillageNameQueryDto,
    @Req() request: { user: { id: string } },
  ): Promise<void> {
    await this.villageNameService.delete(
      Number(villageId),
      Number(nameId),
      query.version,
      request.user.id,
    );
  }
}
