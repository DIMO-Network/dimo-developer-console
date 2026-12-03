export const redirects = [
  { source: '/explorer', destination: '/vehicles', permanent: true },
  {
    source: '/explorer/:tokenId',
    destination: '/vehicles/:tokenId',
    permanent: true,
  },
  // Next takes the first match: each ?tab= rule ahead of the plain one.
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
  // The four-tab layout (2026-12-03) had Branding and Developer access tabs:
  // brands and redirect URIs are on Sharing now, API keys and JWTs on API keys.
  {
    source: '/license/:tokenId/access',
    destination: '/license/:tokenId/api-keys',
    permanent: true,
  },
  {
    source: '/license/:tokenId/branding',
    destination: '/license/:tokenId/sharing',
    permanent: true,
  },
  {
    source: '/license/:tokenId/configurator',
    destination: '/license/:tokenId/sharing',
    permanent: true,
  },
  {
    source: '/license/:tokenId/configurator/:path*',
    destination: '/license/:tokenId/sharing/:path*',
    permanent: true,
  },
];
