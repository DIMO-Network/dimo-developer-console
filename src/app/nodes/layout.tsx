import type { ReactNode } from 'react';
import { authorizedRouteLayout } from '@/layouts/AuthorizedLayout/AuthorizedRouteLayout';
import { NodesGate } from './NodesGate';

const SectionLayout = authorizedRouteLayout('/nodes');

const NodesLayout = ({ children }: Readonly<{ children: ReactNode }>) => (
  <SectionLayout>
    <NodesGate>{children}</NodesGate>
  </SectionLayout>
);

export default NodesLayout;
