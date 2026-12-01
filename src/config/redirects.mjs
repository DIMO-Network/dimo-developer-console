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
    destination: '/license/:tokenId/access',
    permanent: true,
  },
  {
    source: '/license/:tokenId/details',
    has: [{ type: 'query', key: 'tab', value: 'brand' }],
    destination: '/license/:tokenId/branding',
    permanent: true,
  },
  {
    source: '/license/:tokenId/details',
    destination: '/license/:tokenId/vehicles',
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
