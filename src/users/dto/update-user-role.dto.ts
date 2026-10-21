
import { IsEnum } from 'class-validator';
import { Role } from '../../common/auth/role.enum';

export class UpdateUserRoleDto {
  @IsEnum(Role)
  role: Role;
}
