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

  // Next takes the first match, so each ?tab= rule comes before the plain one.
  // The four-tab layout's Developer access and Branding tabs.
  it('sends the retired tab URLs to the tab that has them now', () => {
    expect(redirects).toContainEqual({
      source: '/license/:tokenId/access',
      destination: '/license/:tokenId/api-keys',
      permanent: true,
    });
    expect(redirects).toContainEqual({
      source: '/license/:tokenId/branding',
      destination: '/license/:tokenId/sharing',
      permanent: true,
    });
  });

  it('sends the old details URLs to their tab, permanently and in order', () => {
    const details = redirects.filter((r) => r.source === '/license/:tokenId/details');
    expect(details).toEqual([
      {
        source: '/license/:tokenId/details',
        has: [{ type: 'query', key: 'tab', value: 'config' }],
        destination: '/license/:tokenId/api-keys',
        permanent: true,
      },
      {
        source: '/license/:tokenId/details',
        has: [{ type: 'query', key: 'tab', value: 'brand' }],
        destination: '/license/:tokenId/sharing',
        permanent: true,
      },
      {
        source: '/license/:tokenId/details',
        destination: '/license/:tokenId',
        permanent: true,
      },
    ]);
  });

  it('puts the details rules ahead of the configurator rules', () => {
    const lastDetails = redirects.findLastIndex(
      (r) => r.source === '/license/:tokenId/details',
    );
    const firstConfigurator = redirects.findIndex((r) =>
      r.source.startsWith('/license/:tokenId/configurator'),
    );
    expect(lastDetails).toBeGreaterThanOrEqual(0);
    expect(lastDetails).toBeLessThan(firstConfigurator);
  });

  it('keeps the explorer redirects', () => {
    expect(redirects).toContainEqual({
      source: '/explorer',
      destination: '/vehicles',
      permanent: true,
    });
  });
});
