import { NextFetchEvent, NextResponse } from 'next/server';
import {
  ACCOUNT_SESSION_COOKIE,
  decodeJwtToken,
  isIn,
  isKeySetFailure,
  isSessionExpiredError,
  SESSION_VERDICT_COOKIE,
  SESSION_VERDICT_MAX_AGE,
  sessionVerdictFor,
} from '@/utils/middlewareUtils';
import { checkSession } from '@/services/sessionCheck';
import configuration from '@/config';
import { AxiosError } from 'axios';
import * as Sentry from '@sentry/nextjs';
import type { JWTPayload } from 'jose';
import { cookieName, getCookie } from './services/dimoDevAPI';
import { inviteRedirect } from '@/utils/inviteCookie';

const { LOGIN_PAGES, API_PATH, UNPROTECTED_PATHS } = configuration;

// The sign-up steps that save to an account already made, so they need its
// session. The first step makes the account and has none yet.
const SIGNED_IN_SIGN_UP_STEPS = ['build-for', 'company-information'];

const isSignedInSignUpStep = ({ nextUrl }: NextRequest) =>
  nextUrl.pathname === '/sign-up' &&
  SIGNED_IN_SIGN_UP_STEPS.includes(nextUrl.searchParams.get('flow') ?? '');

const buildRedirectUrl = (path: string, request: NextRequest) =>
  new URL(path, request.url);

// A token that does not verify is no session: the visitor is sent to sign in
// (or gets a 401) rather than an error page. That holds for every failure,
// not only the expected ones -- an attacker can make jose throw other errors
// (an unsupported "crit" header, say), and a failure here must never fall
// through to the error handling below, which lets requests continue.
// keySetDown: the token could not be checked, which says nothing against it.
const verifyToken = async (
  token: string,
): Promise<{ token: JWTPayload | null; keySetDown: boolean }> => {
  try {
    return { token: await decodeJwtToken(token), keySetDown: false };
  } catch (error) {
    if (isKeySetFailure(error)) {
      // Not a bad token but a failure to check it: worth seeing, still no
      // session.
      Sentry.captureException(error);
      console.error('Session token could not be verified:', error);
      return { token: null, keySetDown: true };
    }
    return { token: null, keySetDown: false };
  }
};

const mustBeAuthorize = (request: NextRequest, token: JWTPayload | null) => {
  const url = request.nextUrl.pathname;

  const isAPI = url.startsWith(API_PATH);
  const isPublicAPIPath = UNPROTECTED_PATHS.some(isIn(url));
  return isAPI && !isPublicAPIPath && !token;
};

const handleConnectionError = (error: unknown, isLoginPage: boolean) => {
  if (error instanceof AxiosError) {
    if (error.message === 'Network Error') {
      return isLoginPage ? 'sign-in?error=true' : 'app?error=true';
    }
  }
  return null;
};

const handleExpiredSession = (error: unknown, isLoginPage: boolean) => {
  // isSessionExpiredError, not "any 401": see src/utils/middlewareUtils.ts.
  if (isSessionExpiredError(error)) return 'sign-in?error=expired';
  return isLoginPage ? 'sign-in?error=true' : 'app?error=true';
};

const rememberVerdict = (
  request: NextRequest,
  response: NextResponse,
  verdict: string,
) => {
  response.cookies.set(SESSION_VERDICT_COOKIE, verdict, {
    httpOnly: true,
    secure: request.nextUrl.protocol === 'https:',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_VERDICT_MAX_AGE,
  });
  return response;
};

// The session cookies this request carried go with the answer; the verdict
// always does. One it didn't carry may be newer than it (a session-expired
// dialog's, /api/auth/session) and stays.
const clearSessionCookies = (request: NextRequest, response: NextResponse) => {
  for (const name of [cookieName, ACCOUNT_SESSION_COOKIE]) {
    if (request.cookies.has(name)) response.cookies.delete(name);
  }
  response.cookies.delete(SESSION_VERDICT_COOKIE);
  return response;
};

// A session the check ended (checkSession: no account session, which a session
// from before the console moved to accounts v2 lacks, or one accounts refuses):
// answered as for a visitor with no session, and its cookies cleared, so a
// sign-in page shows instead of sending it back to /sign-in again.
const answerEndedSession = async (request: NextRequest) =>
  clearSessionCookies(request, await validatePublicSession(request, null));

const validatePrivateSession = async (request: NextRequest, token: string) => {
  const isLoginPage = LOGIN_PAGES.includes(request.nextUrl.pathname);
  const verdict = await sessionVerdictFor(token);

  // This session already passed the check below: see SESSION_VERDICT_COOKIE.
  // Accepting a team invite deletes the cookie (src/actions/invites.ts).
  if (request.cookies.get(SESSION_VERDICT_COOKIE)?.value === verdict) {
    return isLoginPage
      ? NextResponse.redirect(buildRedirectUrl('/app', request), { status: 307 })
      : NextResponse.next();
  }

  console.info('Validating private session', request.nextUrl.pathname);
  const check = await checkSession(
    undefined,
    request.cookies.get(ACCOUNT_SESSION_COOKIE)?.value,
  );
  if (check.status === 'ended') return answerEndedSession(request);

  if (check.status === 'unfinished') {
    if (request.nextUrl.searchParams.get('flow')) return NextResponse.next();
    return NextResponse.redirect(
      buildRedirectUrl(`/sign-up?flow=${check.missingFlow}`, request),
      {
        status: 307,
      },
    );
  }

  //TODO: check how isLoginPage affects on safari
  const response = isLoginPage
    ? NextResponse.redirect(buildRedirectUrl('/app', request), { status: 307 })
    : NextResponse.next();
  return rememberVerdict(request, response, verdict);
};

const validatePublicSession = async (
  request: NextRequest,
  token: JWTPayload | null,
  keySetDown = false,
  hadCookie = false,
) => {
  console.info('Validating public session', request.nextUrl.pathname);
  const isLoginPage = LOGIN_PAGES.includes(request.nextUrl.pathname);
  const isAPIProtected = mustBeAuthorize(request, token);
  const isAPI = request.nextUrl.pathname.startsWith(API_PATH);

  if (isAPIProtected && isAPI) {
    return NextResponse.json(
      {
        // `error` and `code` are what the data panels read to say the session
        // ended; `message` stays for callers that already read it.
        error: 'Your session has expired',
        code: 'SESSION_EXPIRED',
        message: 'Unauthorized Access',
      },
      { status: 401 },
    );
  }

  // A redirect would make the browser replay the action's POST at /sign-in,
  // where a login page lets it through and console-api answers 401.
  // The token is missing or did not verify, so a stale cookie goes with this
  // answer: logout()'s endSession() action lands here when the session is gone,
  // and could not delete the cookies itself. Not when the key set was down: the
  // token may be fine, and a brief JWKS outage must not sign the user out.
  if (!isLoginPage && request.headers.has('next-action')) {
    const response = NextResponse.json(
      {
        error: 'Your session has expired',
        code: 'SESSION_EXPIRED',
        message: 'Unauthorized Access',
      },
      { status: 401 },
    );
    // Only the cookie this request carried: an action that left without one
    // and is answered late must not delete the one a session-expired dialog
    // has set since (/api/auth/session).
    if (!keySetDown && hadCookie) return clearSessionCookies(request, response);
    if (!keySetDown) response.cookies.delete(SESSION_VERDICT_COOKIE);
    return response;
  }

  if (!isLoginPage) {
    return NextResponse.redirect(buildRedirectUrl('/sign-in', request), {
      status: 307,
    });
  }

  // Without the session the form could be filled in but never saved. Only page
  // loads: a redirect would replay a server action's POST at /sign-in.
  if (isSignedInSignUpStep(request) && !request.headers.has('next-action')) {
    return NextResponse.redirect(buildRedirectUrl('/sign-in?error=expired', request), {
      status: 307,
    });
  }

  return NextResponse.next();
};

const handleRequest = async (request: NextRequest) => {
  // Before anything that can fail or redirect: an invite link keeps its token.
  const invite = inviteRedirect(request);
  if (invite) return invite;
  const hasError = request.nextUrl.searchParams.get('error');
  const isLoginPage = LOGIN_PAGES.includes(request.nextUrl.pathname);
  let token: JWTPayload | null = null;
  let keySetDown = false;
  let hadCookie = false;
  try {
    const rawToken = await getCookie(cookieName);
    hadCookie = !!rawToken;
    if (rawToken) {
      const verified = await verifyToken(rawToken);
      token = verified.token;
      keySetDown = verified.keySetDown;
    }
    // The data proxy authorizes every request itself (owners through Identity),
    // so it must not depend on console-api's /api/me answering. The session JWT
    // was verified just above.
    if (token && request.nextUrl.pathname.startsWith(`${API_PATH}/data/`)) {
      return NextResponse.next();
    }
    if (rawToken && token) {
      return await validatePrivateSession(request, rawToken);
    }

    return await validatePublicSession(request, token, keySetDown, hadCookie);
  } catch (error: unknown) {
    Sentry.captureException(error);
    console.error('Middleware error:', error);
    // Only a verified session may continue past a failure (the ?error= branch
    // below lets the request through). Anything else is treated as signed out.
    if (!token) return validatePublicSession(request, null, keySetDown, hadCookie);
    let path = handleConnectionError(error, isLoginPage);
    path = path ?? handleExpiredSession(error, isLoginPage);
    const redirectUrl = `${configuration.frontendUrl}${path}`;
    if (!hasError) {
      return Response.redirect(redirectUrl);
    }
    return NextResponse.next();
  }
};

// Sentry 8's webpack plugin wrapped the middleware like this; under Turbopack nothing
// does. Sentry only keeps an Edge function alive to send its events, so on Node the
// proxy asks Next to wait for the flush.
export const proxy = Sentry.wrapMiddlewareWithSentry(
  async (request: NextRequest, event: NextFetchEvent) => {
    try {
      return await handleRequest(request);
    } finally {
      event.waitUntil(Sentry.flush(2000));
    }
  },
);

export const config = {
  // icon.png is the app icon: it needs no session. Excluded by name, not by
  // extension -- a dynamic route (/api/templates/[id]) can end in ".png" too.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon\\.png$|images|api/auth/).*)'],
};
