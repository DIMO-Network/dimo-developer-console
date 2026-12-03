import type { ReactNode } from 'react';
import { authorizedRouteLayout } from '@/layouts/AuthorizedLayout/AuthorizedRouteLayout';
import { LicenseShell } from './components/LicenseShell';

const AuthorizedRouteLayout = authorizedRouteLayout('/license/[tokenId]');

const LicenseLayout = ({
  params,
  children,
}: {
  params: Promise<{ tokenId: string }>;
  children: ReactNode;
}) => (
  <AuthorizedRouteLayout>
    <LicenseShell params={params}>{children}</LicenseShell>
  </AuthorizedRouteLayout>
);
export default LicenseLayout;
