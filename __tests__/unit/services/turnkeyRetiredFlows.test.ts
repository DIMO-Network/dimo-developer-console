/**
 * @jest-environment node
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

// Turnkey retires its legacy OTP, email-auth and email-recovery activities on
// 2027-01-16, and calls the read-write session legacy. Nothing in the console
// may ask for them, directly or through accounts' routes built on them.
const RETIRED: [string, RegExp][] = [
  ['legacy OTP activity', /INIT_OTP_AUTH|OTP_AUTH/],
  ['unversioned or v2 INIT_OTP', /ACTIVITY_TYPE_INIT_OTP(?!_V3)/],
  ['unversioned VERIFY_OTP', /ACTIVITY_TYPE_VERIFY_OTP(?!_V2)/],
  ['email auth', /EMAIL_AUTH|\bemailAuth\(/],
  ['email recovery', /INIT_USER_EMAIL_RECOVERY|initUserEmailRecovery/],
  ['recover user', /RECOVER_USER|stampRecoverUser|\brecoverUser\(/],
  ['read-write session', /CREATE_READ_WRITE_SESSION|createReadWriteSession/],
  ['legacy OTP methods', /\binitOtpAuth\b|\botpAuth\(|stampOtpAuth/],
  ["accounts' v1 code route", /\/api\/auth\/otp/],
];

const ROOT = join(__dirname, '..', '..', '..');
const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|js|mjs)$/.test(name) ? [path] : [];
  });

it("asks Turnkey for none of the flows it retires, directly or through accounts' v1 routes", () => {
  const found = sourceFiles(join(ROOT, 'src')).flatMap((file) => {
    const source = readFileSync(file, 'utf8');
    return RETIRED.filter(([, pattern]) => pattern.test(source)).map(
      ([what]) => `${relative(ROOT, file)}: ${what}`,
    );
  });
  expect(found).toEqual([]);
});
