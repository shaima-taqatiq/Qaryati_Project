import { BadRequestException, Controller, Get, Param, Req } from '@nestjs/common';
import { Role } from '../../common/auth/role.enum';
import { Roles } from '../../common/auth/roles.decorator';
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
