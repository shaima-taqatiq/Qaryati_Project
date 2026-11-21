import { BadRequestException, Controller, Get, Param, Query } from '@nestjs/common';
import { ListSourcesQueryDto } from '../dto/list-sources-query.dto';
import { Role } from '../../common/auth/role.enum';
import { Roles } from '../../common/auth/roles.decorator';
import { SourceService } from '../services/source.service';

@Controller('api/v1/sources')
export class SourceController {
  constructor(private readonly service: SourceService) {}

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
