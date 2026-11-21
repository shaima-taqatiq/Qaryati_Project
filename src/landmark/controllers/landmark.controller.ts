import { BadRequestException, Controller, Get, Param, Query, Req } from '@nestjs/common';
import { Role } from '../../common/auth/role.enum';
import { Roles } from '../../common/auth/roles.decorator';
import { ListLandmarksQueryDto } from '../dto/list-landmarks-query.dto';
import { LandmarkService } from '../services/landmark.service';

function parseId(value: string, field: string): number {
  const id = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(id) || id < 1) {
    throw new BadRequestException(`${field} must be a positive safe integer`);
  }
  return id;
}

@Controller('api/v1/villages/:villageId/landmarks')
export class LandmarkController {
  constructor(private readonly service: LandmarkService) {}

  @Get()
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findAll(
    @Param('villageId') villageId: string,
    @Query() query: ListLandmarksQueryDto,
    @Req() request: { user: { role: Role } },
  ) {
    return this.service.findAll(parseId(villageId, 'villageId'), query, request.user.role);
  }

  @Get(':landmarkId')
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findOne(
    @Param('villageId') villageId: string,
    @Param('landmarkId') landmarkId: string,
    @Req() request: { user: { role: Role } },
  ) {
    return this.service.findOne(parseId(villageId, 'villageId'), parseId(landmarkId, 'landmarkId'), request.user.role);
  }
}
