import type { ReactNode } from 'react';
import { authorizedRouteLayout } from '@/layouts/AuthorizedLayout/AuthorizedRouteLayout';
import { nodeControlPublicUrl } from '@/services/nodeControl/publicUrl';
import { testTemplateBucket } from '@/services/nodeControl/testBucket';
import { NodeLinkSettings } from './NodeLinkSettings';
import { NodesGate } from './NodesGate';

const SectionLayout = authorizedRouteLayout('/nodes');

const NodesLayout = ({ children }: Readonly<{ children: ReactNode }>) => (
  <SectionLayout>
    <NodeLinkSettings
      testBucket={testTemplateBucket()}
      nodeControlUrl={nodeControlPublicUrl()}
    >
      <NodesGate>{children}</NodesGate>
    </NodeLinkSettings>
  </SectionLayout>
);

export default NodesLayout;
