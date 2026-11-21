import { BadRequestException, Controller, Get, Param, Query, Req } from '@nestjs/common';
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
