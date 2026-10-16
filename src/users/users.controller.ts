
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { Roles } from '../common/auth/roles.decorator';
import { Role } from '../common/auth/role.enum';

@Controller('api/v1/users')
@Roles(Role.ADMIN)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreateUserDto) {
    return this.usersService.createUser(dto);
  }
  @Get()
findAll() {
  return this.usersService.findAll();
}
@Get(':id')
findOne(@Param('id') id: string) {
  return this.usersService.findOne(id);
}
}
