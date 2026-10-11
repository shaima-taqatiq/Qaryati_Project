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
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import { VillageNameService } from '../services/names/village-name.service';
import { CreateVillageNameDto } from '../dto/names/create-village-name.dto';
import { UpdateVillageNameDto } from '../dto/names/update-village-name.dto';
import { PageQueryDto } from '../../common/dto/page-query.dto';
import { DataStatus } from '../../common/verification/data-status.enum';
import { NameType } from '../entities/names/name-type.enum';
import { Roles } from '../../common/auth/roles.decorator';
import { Role } from '../../common/auth/role.enum';

@Controller('api/v1/villages/:villageId/names')
export class VillageNameController {
  constructor(private readonly villageNameService: VillageNameService) {}

  @Get()
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findAll(
    @Param('villageId', ParseIntPipe) villageId: number,
    @Query() query: PageQueryDto,
    @Query('nameType') nameType?: NameType,
    @Query('dataStatus') dataStatus?: DataStatus,
  ) {
    return this.villageNameService.findAll(
      villageId,
      query,
      nameType,
      dataStatus,
    );
  }

  @Post()
  @Roles(Role.ADMIN, Role.EDITOR)
  async create(
    @Param('villageId', ParseIntPipe) villageId: number,
    @Body() dto: CreateVillageNameDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const name = await this.villageNameService.create(villageId, dto);
    response.setHeader(
      'Location',
      `/api/v1/villages/${villageId}/names/${name.id}`,
    );
    return name;
  }

  @Put(':nameId')
  @Roles(Role.ADMIN, Role.EDITOR)
  update(
    @Param('villageId', ParseIntPipe) villageId: number,
    @Param('nameId', ParseIntPipe) nameId: number,
    @Body() dto: UpdateVillageNameDto,
  ) {
    return this.villageNameService.update(villageId, nameId, dto);
  }

  @Delete(':nameId')
  @Roles(Role.ADMIN)
  @HttpCode(204)
  async delete(
    @Param('villageId', ParseIntPipe) villageId: number,
    @Param('nameId', ParseIntPipe) nameId: number,
  ): Promise<void> {
    await this.villageNameService.delete(villageId, nameId);
  }
}
