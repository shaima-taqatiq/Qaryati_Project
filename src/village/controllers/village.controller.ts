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
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.villageService.findOne(id);
  }

  @Post()
  @Roles(Role.ADMIN, Role.EDITOR)
  async create(
    @Body() dto: CreateVillageDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const village = await this.villageService.create(dto);
    response.setHeader('Location', `/api/v1/villages/${village.id}`);
    return village;
  }

  @Put(':id')
  @Roles(Role.ADMIN, Role.EDITOR)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateVillageDto,
  ) {
    return this.villageService.update(id, dto);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @HttpCode(204)
  async delete(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: { user: { id: string } },
  ): Promise<void> {
    await this.villageService.delete(id, request.user.id);
  }
}
