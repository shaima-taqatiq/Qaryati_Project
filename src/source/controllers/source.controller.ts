import { BadRequestException, Body, Controller, Get, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CreateSourceDto } from '../dto/create-source.dto';
import { ListSourcesQueryDto } from '../dto/list-sources-query.dto';
import { Role } from '../../common/auth/role.enum';
import { Roles } from '../../common/auth/roles.decorator';
import { SourceService } from '../services/source.service';

@Controller('api/v1/sources')
export class SourceController {
  constructor(private readonly service: SourceService) {}

  @Post()
  @Roles(Role.ADMIN, Role.EDITOR)
  async create(
    @Body() dto: CreateSourceDto,
    @Req() request: { user: { id: string } },
    @Res({ passthrough: true }) response: Response,
  ) {
    const source = await this.service.create(dto, request.user.id);
    response.setHeader('Location', `/api/v1/sources/${source.id}`);
    return source;
  }

  @Get()
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findAll(@Query() query: ListSourcesQueryDto) {
    return this.service.findAll(query);
  }

  @Get(':id')
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findOne(@Param('id') value: string) {
    const id = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(id) || id < 1) {
      throw new BadRequestException('Source ID must be a positive safe integer');
    }
    return this.service.findOne(id);
  }
}
