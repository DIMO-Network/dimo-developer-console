import { redirects } from '../../../src/config/redirects.mjs';

describe('redirects', () => {
  it('sends the old configurator URLs to sharing, permanently and in order', () => {
    const list = redirects.findIndex(
      (r) => r.source === '/license/:tokenId/configurator',
    );
    const nested = redirects.findIndex(
      (r) => r.source === '/license/:tokenId/configurator/:path*',
    );
    expect(redirects[list]).toEqual({
      source: '/license/:tokenId/configurator',
      destination: '/license/:tokenId/sharing',
      permanent: true,
    });
    expect(redirects[nested]).toEqual({
      source: '/license/:tokenId/configurator/:path*',
      destination: '/license/:tokenId/sharing/:path*',
      permanent: true,
    });
    expect(list).toBeGreaterThanOrEqual(0);
    expect(list).toBeLessThan(nested);
  });

  it('keeps the explorer redirects', () => {
    expect(redirects).toContainEqual({
      source: '/explorer',
      destination: '/vehicles',
      permanent: true,
    });
  });
});
