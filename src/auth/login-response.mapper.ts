import { ACCESS_TOKEN_LIFETIME_SECONDS } from './access-token.service';
import type { AppUser } from '../users/entities/app-user.entity';

export function toLoginResponse(
  user: Pick<AppUser, 'id' | 'username' | 'email' | 'role'>,
  accessToken: string,
) {
  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_TOKEN_LIFETIME_SECONDS,
    user: toPublicLoginUser(user),
  };
}

export function toPublicLoginUser(
  user: Pick<AppUser, 'id' | 'username' | 'email' | 'role'>,
) {
  return {
    id: String(user.id),
    username: user.username,
    email: user.email,
    role: user.role,
  };
}
