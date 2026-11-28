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
import { VillageService } from '../services/village.service';
import { CreateVillageDto } from '../dto/create-village.dto';
import { UpdateVillageDto } from '../dto/update-village.dto';
import { ListVillagesQueryDto } from '../dto/list-villages-query.dto';
import { Roles } from '../../common/auth/roles.decorator';
import { Role } from '../../common/auth/role.enum';

@Controller('api/v1/villages')
export class VillageController {
  constructor(private readonly villageService: VillageService) {}

  @Get()
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findAll(@Query() query: ListVillagesQueryDto) {
    return this.villageService.findAll(query);
  }

  @Get(':id')
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findOne(@Param('id', ParseSafeIdPipe) id: string | number) {
    return this.villageService.findOne(Number(id));
  }

  @Post()
  @Roles(Role.ADMIN, Role.EDITOR)
  async create(
    @Body() dto: CreateVillageDto,
    @Req() request: { user: { id: string } },
    @Res({ passthrough: true }) response: Response,
  ) {
    const village = await this.villageService.create(dto, request.user.id);
    response.setHeader('Location', `/api/v1/villages/${village.id}`);
    return village;
  }

  @Put(':id')
  @Roles(Role.ADMIN, Role.EDITOR)
  update(
    @Param('id', ParseSafeIdPipe) id: string | number,
    @Body() dto: UpdateVillageDto,
    @Req() request: { user: { id: string } },
  ) {
    return this.villageService.update(Number(id), dto, request.user.id);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @HttpCode(204)
  async delete(
    @Param('id', ParseSafeIdPipe) id: string | number,
    @Req() request: { user: { id: string } },
  ): Promise<void> {
    await this.villageService.delete(Number(id), request.user.id);
  }
}
