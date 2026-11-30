export const redirects = [
  { source: '/explorer', destination: '/vehicles', permanent: true },
  {
    source: '/explorer/:tokenId',
    destination: '/vehicles/:tokenId',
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
