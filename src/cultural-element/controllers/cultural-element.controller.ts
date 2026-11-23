import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CreateCulturalElementDto } from '../dto/create-cultural-element.dto';
import { DeleteCulturalElementQueryDto } from '../dto/delete-cultural-element-query.dto';
import { UpdateCulturalElementDto } from '../dto/update-cultural-element.dto';
import { Role } from '../../common/auth/role.enum';
import { Roles } from '../../common/auth/roles.decorator';
import { ListCulturalElementsQueryDto } from '../dto/list-cultural-elements-query.dto';
import { CulturalElementService } from '../services/cultural-element.service';

function parseId(value: string, field: string): number {
  const id = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(id) || id < 1) {
    throw new BadRequestException(`${field} must be a positive safe integer`);
  }
  return id;
}

@Controller('api/v1/villages/:villageId/cultural-elements')
export class CulturalElementController {
  constructor(private readonly service: CulturalElementService) {}

  @Post()
  @Roles(Role.ADMIN, Role.EDITOR)
  async create(
    @Param('villageId') villageId: string,
    @Body() dto: CreateCulturalElementDto,
    @Req() request: { user: { id: string } },
    @Res({ passthrough: true }) response: Response,
  ) {
    const element = await this.service.create(parseId(villageId, 'villageId'), dto, request.user.id);
    response.setHeader('Location', `/api/v1/villages/${element.villageId}/cultural-elements/${element.id}`);
    return element;
  }

  @Put(':elementId')
  @Roles(Role.ADMIN, Role.EDITOR)
  update(
    @Param('villageId') villageId: string,
    @Param('elementId') elementId: string,
    @Body() dto: UpdateCulturalElementDto,
    @Req() request: { user: { id: string } },
  ) {
    return this.service.update(parseId(villageId, 'villageId'), parseId(elementId, 'elementId'), dto, request.user.id);
  }

  @Delete(':elementId')
  @Roles(Role.ADMIN)
  @HttpCode(204)
  delete(
    @Param('villageId') villageId: string,
    @Param('elementId') elementId: string,
    @Query() query: DeleteCulturalElementQueryDto,
    @Req() request: { user: { id: string } },
  ): Promise<void> {
    return this.service.delete(parseId(villageId, 'villageId'), parseId(elementId, 'elementId'), query.version, request.user.id);
  }

  @Get()
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findAll(
    @Param('villageId') villageId: string,
    @Query() query: ListCulturalElementsQueryDto,
    @Req() request: { user: { role: Role } },
  ) {
    return this.service.findAll(parseId(villageId, 'villageId'), query, request.user.role);
  }

  @Get(':elementId')
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findOne(
    @Param('villageId') villageId: string,
    @Param('elementId') elementId: string,
    @Req() request: { user: { role: Role } },
  ) {
    return this.service.findOne(parseId(villageId, 'villageId'), parseId(elementId, 'elementId'), request.user.role);
  }
}
