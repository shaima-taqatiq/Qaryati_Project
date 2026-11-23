import * as argon2 from 'argon2';

export function hashUserPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}
