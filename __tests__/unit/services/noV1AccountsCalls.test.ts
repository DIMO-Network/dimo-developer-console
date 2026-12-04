/**
 * @jest-environment node
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

// The console calls accounts v2 only (/api/v2): v1 is deprecated, kept for
// installed mobile builds that can't update. The flows suite checks the requests
// a sign-in makes; this checks that nothing in the source can make another.

const ROOT = join(__dirname, '..', '..', '..');
const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory())
      return name === '__fixtures__' ? [] : sourceFiles(path);
    return /\.(ts|tsx|js|mjs)$/.test(name) ? [path] : [];
  });
// Comments may name the v1 routes (as history); code may not.
const code = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const files = sourceFiles(join(ROOT, 'src')).map((file) => ({
  name: relative(ROOT, file),
  source: code(readFileSync(file, 'utf8')),
}));

describe('no request goes to a v1 accounts path', () => {
  it.each([
    ['the v1 lookup, sign-up and recovery routes (/api/account...)', /\/api\/account\b/],
    ['the v1 code and email-auth routes', /\/api\/auth\/(otp|email)\b/],
    ['the v1 client', /services\/globalAccount\b|globalAccountClient/],
  ])('nothing in src calls %s', (_what, pattern) => {
    expect(
      files.filter(({ source }) => pattern.test(source)).map(({ name }) => name),
    ).toEqual([]);
  });

  it('the v1 client is gone', () => {
    expect(existsSync(join(ROOT, 'src', 'services', 'globalAccount.ts'))).toBe(false);
  });

  // Only the SDK's settings read accounts' origin: every call goes through the
  // SDK, which adds /api/v2.
  it("reads accounts' origin in one place, the SDK's settings", () => {
    expect(
      files
        .filter(({ source }) => source.includes('NEXT_PUBLIC_GA_API'))
        .map(({ name }) => name),
    ).toEqual(['src/services/accountsSdk.ts']);
  });
});
