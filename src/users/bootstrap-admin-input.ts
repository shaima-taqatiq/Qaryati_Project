import { createInterface } from 'node:readline/promises';

async function hiddenPassword(prompt: string): Promise<string> {
  const input = process.stdin;

  if (!input.isTTY || !input.setRawMode) {
    throw new Error('Interactive terminal required');
  }

  process.stdout.write(prompt);
  input.setRawMode(true);
  input.resume();
  input.setEncoding('utf8');

  return new Promise<string>((resolve, reject) => {
    let value = '';

    const finish = (error?: Error) => {
      input.off('data', onData);
      input.setRawMode(false);
      input.pause();
      process.stdout.write('\n');

      if (error) reject(error);
      else resolve(value);
    };

    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\u0003' || ch === '\u0004') {
          finish(new Error('Cancelled'));
          return;
        }

        if (ch === '\r' || ch === '\n') {
          finish();
          return;
        }

        if (ch === '\u007f' || ch === '\b') {
          value = value.slice(0, -1);
        } else if (ch >= ' ') {
          if (value.length >= 128) {
            finish(new Error('Password too long'));
            return;
          }
          value += ch;
        }
      }
    };

    input.on('data', onData);
  });
}

export async function readInitialAdminInput(prompt: string) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('Interactive terminal required');
  }

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  let username: string;
  let email: string;

  try {
    const confirmed = await rl.question(prompt);

    if (confirmed !== 'CREATE FIRST ADMIN') {
      throw new Error('Cancelled');
    }

    username = await rl.question('Username: ');
    email = await rl.question('Email: ');
  } finally {
    rl.close();
  }

  const password = await hiddenPassword('Password (hidden): ');
  const confirmation = await hiddenPassword('Confirm password (hidden): ');

  if (password !== confirmation) {
    throw new Error('Passwords do not match');
  }

  return { username, email, password };
}
