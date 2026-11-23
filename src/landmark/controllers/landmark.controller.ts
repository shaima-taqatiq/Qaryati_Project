import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CreateLandmarkDto } from '../dto/create-landmark.dto';
import { DeleteLandmarkQueryDto } from '../dto/delete-landmark-query.dto';
import { UpdateLandmarkDto } from '../dto/update-landmark.dto';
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

  @Post()
  @Roles(Role.ADMIN, Role.EDITOR)
  async create(
    @Param('villageId') villageId: string,
    @Body() dto: CreateLandmarkDto,
    @Req() request: { user: { id: string } },
    @Res({ passthrough: true }) response: Response,
  ) {
    const landmark = await this.service.create(parseId(villageId, 'villageId'), dto, request.user.id);
    response.setHeader('Location', `/api/v1/villages/${landmark.villageId}/landmarks/${landmark.id}`);
    return landmark;
  }

  @Put(':landmarkId')
  @Roles(Role.ADMIN, Role.EDITOR)
  update(
    @Param('villageId') villageId: string,
    @Param('landmarkId') landmarkId: string,
    @Body() dto: UpdateLandmarkDto,
    @Req() request: { user: { id: string } },
  ) {
    return this.service.update(
      parseId(villageId, 'villageId'), parseId(landmarkId, 'landmarkId'), dto, request.user.id,
    );
  }

  @Delete(':landmarkId')
  @Roles(Role.ADMIN)
  @HttpCode(204)
  delete(
    @Param('villageId') villageId: string,
    @Param('landmarkId') landmarkId: string,
    @Query() query: DeleteLandmarkQueryDto,
    @Req() request: { user: { id: string } },
  ): Promise<void> {
    return this.service.delete(
      parseId(villageId, 'villageId'), parseId(landmarkId, 'landmarkId'), query.version, request.user.id,
    );
  }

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
