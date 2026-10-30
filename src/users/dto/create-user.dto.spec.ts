import { ValidationPipe } from '@nestjs/common';
import { CreateUserDto } from './create-user.dto';
import { Role } from '../../common/auth/role.enum';

describe('CreateUserDto username validation', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  const validate = (username: unknown) =>
    pipe.transform(
      {
        username,
        email: 'valid@example.test',
        password: 'ValidPassword123!',
        role: Role.VIEWER,
      },
      { type: 'body', metatype: CreateUserDto },
    );

  it.each(['   ', ' ab ', '', 123, null])(
    'rejects invalid username %j',
    async (username) => {
      await expect(validate(username)).rejects.toMatchObject({ status: 400 });
    },
  );

  it('trims a valid username before checking length and returning it', async () => {
    const dto = await validate('  Diala  ');
    expect(dto.username).toBe('Diala');
  });

  it('does not trim password spaces', async () => {
    const password = ' ValidPassword123! ';
    const dto = await pipe.transform(
      {
        username: 'Diala',
        email: 'valid@example.test',
        password,
        role: Role.VIEWER,
      },
      { type: 'body', metatype: CreateUserDto },
    );
    expect(dto.password).toBe(password);
  });
});
