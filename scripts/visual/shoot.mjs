// Screenshots every harness route. Usage:
//   node scripts/visual/shoot.mjs --label=after [--themes=dark,light] [--viewports=desktop,mobile] [--only=<regex>] [--locales=en,es] [--debug]
// --locales shoots other languages too: a route's texts are looked up in messages/,
// and the language is part of the file name (none for English).
// --debug prints browser console errors and failed requests for each shot.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { loadKeys } from './keys.mjs';
import { ROUTES } from './routes.mjs';
import * as fx from './fixtures.mjs';
import { identityHandler } from './identity.mjs';
import { dataApiHandler } from './dataApi.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')),
);
const label = args.label ?? 'after';
const themes = (args.themes ?? 'dark,light').split(',');
const viewports = (args.viewports ?? 'desktop,mobile').split(',');
const locales = (args.locales ?? 'en').split(',');
const only = args.only ? new RegExp(args.only) : null;
const BASE = args.base ?? 'http://localhost:3000';
const debug = 'debug' in args;
// Next's dev-mode indicator ("N" badge) is not part of the UI. It is hidden only
// after devOverlayProblem() has confirmed it shows no error dialog or issues.
const HIDE_DEV_OVERLAY = 'nextjs-portal { display: none !important; }';
const HYDRATION = /hydrat|did not match|server rendered|text content does not match/i;
const MAX_HEIGHT = 8000;
const SIZES = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
  // Only when asked for: between the phone and the desktop layouts.
  tablet: { width: 820, height: 1100 },
  laptop: { width: 1100, height: 800 },
};

const readMessages = async (locale) => {
  const dir = new URL(`../../messages/${locale}/`, import.meta.url);
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.json')).sort();
  return Promise.all(
    files.map(async (f) => JSON.parse(await fs.readFile(new URL(f, dir), 'utf8'))),
  );
};
/** Text of a route, as the page has it in a language; what isn't copy stays. */
const translator = async (locale) => {
  if (locale === 'en') return { exactly: (text) => text, anyOf: (text) => text };
  const [en, other] = await Promise.all(['en', locale].map(readMessages));
  const pairs = [];
  const pair = (a, b) =>
    Object.entries(a).forEach(([k, v]) =>
      typeof v === 'string' ? pairs.push([v, b?.[k]]) : pair(v, b?.[k] ?? {}),
    );
  en.forEach((area, i) => pair(area, other[i]));
  const segments = (message) =>
    message.split(/\{[^{}]*\}|<\/?\w+>/).map((part) => part.trim());
  // The longest stretch without a placeholder or a tag.
  const plain = (message) =>
    segments(message).reduce((a, b) => (b.length > a.length ? b : a), '');
  const escaped = (part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // "Step 6 of 8" is "Step {index} of {total}", filled in. Of the messages it
  // fits, those with the most words of their own: "{a} {b}" fits anything.
  const filled = (text) => {
    const literal = (v) => segments(v).join('').length;
    const fits = pairs.flatMap(([v, o]) => {
      if (!o || !plain(v) || !/^[^{}<>]*(\{\w+\}[^{}<>]*)+$/.test(v)) return [];
      const names = [...v.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      const m = text.match(
        new RegExp(
          `^${v
            .split(/\{\w+\}/)
            .map(escaped)
            .join('(.+)')}$`,
        ),
      );
      const fill = () =>
        names.reduce((t, n, i) => t.replace(`{${n}}`, say.exactly(m[i + 1])), o);
      return m ? [{ size: literal(v), fill }] : [];
    });
    const most = Math.max(...fits.map(({ size }) => size));
    return fits.filter(({ size }) => size === most).map(({ fill }) => fill());
  };
  const say = {
    // The whole message, as a selector has it.
    exactly: (text) =>
      pairs.find(([v, o]) => v === text && o)?.[1] ?? filled(text)[0] ?? text,
    // Anything the text may be: two parts of the console can word it differently.
    anyOf: (text) => {
      const same = pairs.filter(([v, o]) => v === text && o).map(([, o]) => o);
      const whole = same.length ? same : filled(text);
      const parts = whole.length
        ? whole
        : pairs
            .filter(([v, o]) => o && segments(v).some((x) => x.includes(text)))
            .map(([, o]) => o);
      const found = [...new Set(parts.map(plain))];
      return found.length ? new RegExp(found.map(escaped).join('|')) : text;
    },
  };
  return say;
};

const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out', label);
await fs.mkdir(outDir, { recursive: true });
const keys = await loadKeys();
const browser = await chromium.launch();
const failures = [];
// Hosts the pages asked for that no mock answers.
const refused = new Set();
const errorsFile = path.join(outDir, 'errors.json');
// Every page error of the final attempt of each shot, for diffing against a
// baseline run. A partial (--only) run replaces just the shots it re-took.
const pageErrors = [];
const shotKey = (e) => `${e.route} ${e.theme} ${e.viewport}`;

async function prepare(context, route, theme, locale) {
  await context.addCookies([
    { name: 'NEXT_LOCALE', value: locale, domain: 'localhost', path: '/' },
  ]);
  // Copy buttons write to the clipboard; without the grant headless Chromium
  // rejects and the success toast never shows.
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: BASE,
  });
  // Nothing leaves this machine: what the mocks below don't answer is refused, and
  // listed at the end. Playwright asks the newest route first, so this one is last.
  await context.route(
    (url) => /^(https?|wss?):$/.test(url.protocol) && url.hostname !== 'localhost',
    (r) => {
      refused.add(new URL(r.request().url()).origin);
      return r.abort();
    },
  );
  await context.route('https://identity-api.dev.dimo.zone/query', (r) =>
    identityHandler(r, {
      noLicenses: route.noLicenses,
      notShared: route.notShared,
      memberSigner: route.memberSigner,
    }),
  );
  await context.route(/\/api\/templates\?/, (r) =>
    r.fulfill({ json: fx.TEMPLATE_SEARCH }),
  );
  await context.route(/\/api\/templates\/[^/?]+/, (r) =>
    r.fulfill({ json: fx.TEMPLATE_DETAIL }),
  );
  await context.route(/\/api\/data\/(telemetry|fetch)/, (r) =>
    dataApiHandler(r, {
      notShared: route.notShared,
      dataErrors: route.dataErrors,
      noAccess: route.dataNoAccess,
    }),
  );
  await context.addInitScript((t) => {
    // next-themes: default storage key `theme`; master defaults to dark.
    localStorage.setItem('theme', t);
  }, theme);
  if (route.guest) return;
  const cookies = [
    {
      name: 'session-token',
      value: keys.sessionJwt,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ];
  cookies.push({
    name: 'account-session',
    value: keys.sessionJwt,
    domain: 'localhost',
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
  });
  // The active team travels to the mock as X-Team-Id (contracts C4).
  if (route.team)
    cookies.push({
      name: 'active_team',
      value: route.team,
      domain: 'localhost',
      path: '/',
      sameSite: 'Lax',
    });
  if (route.inviteToken)
    cookies.push({
      name: 'invite_token',
      value: 'harness-invite-token',
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    });
  await context.addCookies(cookies);

  await context.addInitScript(
    ({
      session,
      embedded,
      devJwtKey,
      devJwts,
      signerKey,
      memberJwtKey,
      memberJwts,
      wallet,
    }) => {
      sessionStorage.setItem('globalAccount', JSON.stringify(session));
      localStorage.setItem(
        'globalAccountSession',
        JSON.stringify({ ...session, role: 'owner', eKey: embedded, hasPasskey: true }),
      );
      localStorage.setItem(
        'signerProof',
        JSON.stringify({ wallet: wallet, expiry: session.expiry, state: 'done' }),
      );
      localStorage.setItem('GlobalAccountEmbeddedKey', JSON.stringify(embedded));
      localStorage.setItem(devJwtKey, JSON.stringify(devJwts));
      // Wallet registration (C6) runs once per session and needs a Turnkey
      // signature the mock can't make: mark it done.
      sessionStorage.setItem(signerKey, JSON.stringify('done'));
      if (memberJwts) localStorage.setItem(memberJwtKey, JSON.stringify(memberJwts));
    },
    {
      session: {
        email: fx.USER_EMAIL,
        subOrganizationId: fx.SUB_ORG.subOrganizationId,
        token: keys.credentialBundle,
        expiry: Math.floor(Date.now() / 1000) + 86400,
      },
      embedded: keys.embeddedPrivateKey,
      devJwtKey: `devJwt_${fx.LICENSE.clientId}_list_v1`,
      devJwts: [{ token: keys.devJwt, createdAt: Date.parse('2026-09-20T14:30:00Z') }],
      signerKey: `signerRegistered:${fx.WALLET}`,
      wallet: fx.WALLET,
      // Members keep developer JWTs per wallet (src/utils/devJwt.ts).
      memberJwtKey: `devJwt_${fx.LICENSE.clientId}_${fx.WALLET}_list_v1`,
      memberJwts: route.memberJwt
        ? [{ token: keys.memberDevJwt, createdAt: Date.parse('2026-09-20T14:30:00Z') }]
        : null,
    },
  );
}

// The console scrolls inside a fixed-height layout, so fullPage alone captures one
// viewport. Grow the viewport by the inner scroll overflow and reset scroll.
async function growToContent(page, size) {
  const overflow = await page.evaluate(() => {
    let max = 0;
    for (const el of document.querySelectorAll('*')) {
      if (!/(auto|scroll)/.test(getComputedStyle(el).overflowY)) continue;
      max = Math.max(max, el.scrollHeight - el.clientHeight);
      el.scrollTop = 0;
    }
    return max;
  });
  if (overflow > 0) {
    await page.setViewportSize({
      width: size.width,
      height: Math.min(size.height + overflow, MAX_HEIGHT),
    });
    await page.waitForTimeout(300);
  }
}

// Next 15.5 renders its dev tools in <nextjs-portal>'s shadow root: an open
// error overlay has [data-nextjs-dialog]; the badge gets data-error="true" and
// an [data-issues-count] once any runtime/console error has been reported.
function devOverlayProblem() {
  const root = document.querySelector('nextjs-portal')?.shadowRoot;
  if (!root) return null;
  const clean = (t) => (t ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
  const dialog = root.querySelector('[data-nextjs-dialog]');
  if (dialog) return { text: `error overlay open: ${clean(dialog.textContent)}` };
  const count = root.querySelector('[data-issues-count]');
  if (count || root.querySelector('[data-next-badge][data-error="true"]'))
    return {
      text: `dev badge reports issues: ${clean(count?.textContent) || '?'}`,
      count: parseInt(clean(count?.textContent), 10) || null,
    };
  return null;
}

async function shootOnce(route, theme, vp, locale, say, file, errors) {
  const context = await browser.newContext({ viewport: SIZES[vp], bypassCSP: true });
  await prepare(context, route, theme, locale);
  const page = await context.newPage();
  const hydrationErrors = [];
  // Every console error / page error text, to match against knownConsoleWarning.
  const allErrors = [];
  const record = (message) => {
    allErrors.push(message);
    if (HYDRATION.test(message)) hydrationErrors.push(message);
  };
  page.on('pageerror', (e) => {
    errors.push({
      route: locale === 'en' ? route.name : `${route.name}--${locale}`,
      theme,
      viewport: vp,
      message: e.message.split('\n')[0],
    });
    record(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') record(m.text());
    if (debug && m.type() === 'error' && !/^Failed to load resource/.test(m.text()))
      console.log(`    [console] ${m.text().slice(0, 300)}`);
  });
  if (debug) {
    const noise = /\/__nextjs|\/_next\/webpack-hmr/;
    page.on('pageerror', (e) =>
      console.log(
        `    [pageerror] ${e.message.slice(0, 3000)}\n${(e.stack ?? '').slice(0, 600)}`,
      ),
    );
    page.on('requestfailed', (r) => {
      if (!noise.test(r.url()))
        console.log(`    [failed] ${r.method()} ${r.url()} ${r.failure()?.errorText}`);
    });
    page.on('response', (r) => {
      if (r.status() >= 400 && !noise.test(r.url()))
        console.log(`    [${r.status()}] ${r.request().method()} ${r.url()}`);
    });
  }
  try {
    await page.goto(BASE + route.path, { waitUntil: 'networkidle', timeout: 90_000 });
    const expected = new URL(BASE + route.path).pathname;
    if (new URL(page.url()).pathname !== expected)
      throw new Error(`redirected to ${page.url()}`);
    if (route.ready)
      await page.getByText(say.anyOf(route.ready)).first().waitFor({ timeout: 30_000 });
    for (const [selector, value] of Object.entries(route.fill ?? {}))
      await page.locator(selector).first().fill(value);
    if (route.offline) await context.setOffline(true);
    for (const selector of [route.click ?? []].flat()) {
      await page
        .locator(
          selector.replace(/^text="(.*)"$/, (_, text) => `text="${say.exactly(text)}"`),
        )
        .first()
        .click();
      await page.waitForTimeout(600);
    }
    if (route.after)
      await page.getByText(say.anyOf(route.after)).first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(400);
    const overlay = await page.evaluate(devOverlayProblem);
    // knownConsoleWarning {pattern, reason}: messages matching the pattern are
    // logged and excluded; everything else still fails. The dev badge only
    // exposes a count, so at most as many issues as matched messages are excused.
    const known = route.knownConsoleWarning;
    const matched = known ? allErrors.filter((m) => known.pattern.test(m)) : [];
    const unknownHydration = hydrationErrors.filter(
      (m) => !(known && known.pattern.test(m)),
    );
    const hydration = unknownHydration[0]?.split('\n')[0].slice(0, 160);
    let overlayProblem = overlay?.text ?? null;
    if (overlay && known && overlay.count !== undefined && overlay.count !== null) {
      if (overlay.count <= matched.length) overlayProblem = null;
    }
    if (known && matched.length)
      console.log(`    known warning (${known.reason}): ${matched.length} matched`);
    if (hydration || overlayProblem) {
      // Not retried: these come from the app, and a warm retry usually hides them.
      const error = new Error(
        hydration ? `hydration error: ${hydration}` : overlayProblem,
      );
      error.final = true;
      throw error;
    }
    await page.addStyleTag({ content: HIDE_DEV_OVERLAY });
    await growToContent(page, SIZES[vp]);
    // hover: a selector to rest the pointer on for the shot (hover states).
    if (route.hover) {
      await page.locator(route.hover).first().hover();
      await page.waitForTimeout(300);
    }
    await page.screenshot({ path: file, fullPage: true });
    await fs.rm(file.replace(/\.png$/, '.FAILED.png'), { force: true });
  } catch (e) {
    await page
      .screenshot({ path: file.replace(/\.png$/, '.FAILED.png'), fullPage: true })
      .catch(() => {});
    throw e;
  } finally {
    await context.close();
  }
}

for (const locale of locales) {
  const say = await translator(locale);
  for (const route of ROUTES) {
    if (only && !only.test(route.name)) continue;
    for (const theme of themes) {
      for (const vp of viewports) {
        if (route.viewports && !route.viewports.includes(vp)) continue;
        const name = locale === 'en' ? route.name : `${route.name}--${locale}`;
        const file = path.join(outDir, `${name}--${theme}--${vp}.png`);
        let error;
        let errors;
        // One retry: another agent's save can hot-reload the shared dev server mid-run
        // (hydration and dev-overlay errors are final; see shootOnce).
        for (let attempt = 0; attempt < 2; attempt++) {
          errors = [];
          try {
            await shootOnce(route, theme, vp, locale, say, file, errors);
            error = null;
            break;
          } catch (e) {
            error = e;
            if (e.final) break;
            if (attempt === 0)
              console.log(
                `    retrying after: ${e.message.split('\n')[0].slice(0, 200)}`,
              );
          }
        }
        pageErrors.push({ route: name, theme, viewport: vp, errors });
        if (error)
          failures.push(`${name} ${theme} ${vp}: ${error.message.split('\n')[0]}`);
        console.log(`${error ? '✗' : '✓'} ${name} ${theme} ${vp}`);
      }
    }
  }
}
await browser.close();
if (refused.size) console.log(`Not sent: ${[...refused].sort().join(', ')}`);
let previous = [];
try {
  previous = JSON.parse(await fs.readFile(errorsFile, 'utf8'));
} catch {
  // first run for this label
}
const retaken = new Set(pageErrors.map(shotKey));
await fs.writeFile(
  errorsFile,
  JSON.stringify(
    [
      ...previous.filter((e) => !retaken.has(shotKey(e))),
      ...pageErrors.flatMap((shot) => shot.errors),
    ],
    null,
    2,
  ) + '\n',
);
if (failures.length) {
  console.log(`\n${failures.length} failed:\n${failures.join('\n')}`);
  process.exit(1);
}
