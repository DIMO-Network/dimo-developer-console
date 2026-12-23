import type { ReactNode } from 'react';
import { authorizedRouteLayout } from '@/layouts/AuthorizedLayout/AuthorizedRouteLayout';
import { testTemplateBucket } from '@/services/nodeControl/testBucket';
import { NodeLinkSettings } from './NodeLinkSettings';
import { NodesGate } from './NodesGate';

const SectionLayout = authorizedRouteLayout('/nodes');

const NodesLayout = ({ children }: Readonly<{ children: ReactNode }>) => (
  <SectionLayout>
    <NodeLinkSettings testBucket={testTemplateBucket()}>
      <NodesGate>{children}</NodesGate>
    </NodeLinkSettings>
  </SectionLayout>
);

export default NodesLayout;
