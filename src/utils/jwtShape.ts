// A Turnkey session JWT's shape: three base64url parts. The account-session
// cookie is the browser's to write, so a value of any other shape (a newline,
// a character outside Latin-1, which no header can carry) is no session and is
// never sent on (checkSession, POST /api/auth/session).
const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

export const isJwtShaped = (value: string): boolean => JWT_SHAPE.test(value);
