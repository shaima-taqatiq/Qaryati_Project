import {
  Body,
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  Query,
} from '@nestjs/common';

import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserRoleDto } from './dto/update-user-role.dto';
import { UpdateUserStatusDto } from './dto/update-user-status.dto';
import {
  ListUsersQueryDto,
  USER_LIST_QUERY_KEYS,
} from './dto/list-users-query.dto';

import { Roles } from '../common/auth/roles.decorator';
import { Role } from '../common/auth/role.enum';

type AuthenticatedRequest = {
  user: {
    id: string;
    role: Role;
  };
};

@Controller('api/v1/users')
@Roles(Role.ADMIN)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body() dto: CreateUserDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.usersService.createUser(dto, request.user.id);
  }

  @Get()
  async findAll() {
    return this.usersService.findAll();
  }

  @Get('paginated')
  async findPaginated(
    @Query() query: ListUsersQueryDto,
    @Req() request: { query: Record<string, unknown> },
  ) {
    // class-transformer discards prototype-related keys before DTO validation.
    if (
      Object.keys(request.query).some(
        (key) => !USER_LIST_QUERY_KEYS.includes(key),
      )
    )
      throw new BadRequestException('Unsupported user list query parameter');
    return this.usersService.findPaginated(query);
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return this.usersService.findOne(id);
  }

  @Patch(':id/role')
  async updateRole(
    @Param('id') id: string,
    @Body() dto: UpdateUserRoleDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.usersService.updateRole(id, dto.role, request.user.id);
  }

  @Patch(':id/status')
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateUserStatusDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.usersService.updateStatus(id, dto.enabled, request.user.id);
  }
}
