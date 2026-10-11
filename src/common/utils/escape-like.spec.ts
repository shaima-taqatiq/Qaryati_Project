import { escapeLike } from './escape-like';

describe('escapeLike', () => {
  it('escapes percent signs', () => {
    expect(escapeLike('100%')).toBe('100\\%');
  });

  it('escapes underscores', () => {
    expect(escapeLike('village_name')).toBe('village\\_name');
  });

  it('escapes backslashes', () => {
    expect(escapeLike('a\\b')).toBe('a\\\\b');
  });

  it('escapes all special characters together', () => {
    expect(escapeLike('a%_\\b')).toBe('a\\%\\_\\\\b');
  });

  it('leaves ordinary text unchanged', () => {
    expect(escapeLike('Nablus Village')).toBe('Nablus Village');
  });
});
