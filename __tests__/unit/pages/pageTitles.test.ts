import configuration from '@/config';

jest.mock('@/app/license/[tokenId]/sharing/components/ListView', () => ({
  ListView: () => null,
}));
jest.mock('@/app/license/[tokenId]/sharing/new/components/View', () => ({
  View: () => null,
}));
jest.mock('@/app/license/[tokenId]/sharing/[id]/components/View', () => ({
  View: () => null,
}));
jest.mock('@/app/license/[tokenId]/vehicles/components/VehiclesTab', () => ({
  VehiclesTab: () => null,
}));
jest.mock('@/app/license/[tokenId]/api-keys/components/ApiKeysTab', () => ({
  ApiKeysTab: () => null,
}));
jest.mock('@/app/vehicles/components/LicenseVehiclesRedirect', () => ({
  LicenseVehiclesRedirect: () => null,
}));
jest.mock('@/components/OwnerOnly', () => ({ OwnerOnly: () => null }));
jest.mock('@/layouts/AuthorizedLayout/AuthorizedLayout', () => ({
  AuthorizedLayout: () => null,
}));
jest.mock('@/app/templates/templatesPage/View', () => ({ TemplatesPage: () => null }));
jest.mock('@/app/templates/new/components/PresetView', () => ({
  PresetView: () => null,
}));
jest.mock('@/app/app/list/components/View', () => ({ View: () => null }));

jest.mock('@/app/nodes/components/NodesList', () => ({ NodesList: () => null }));
jest.mock('@/app/nodes/NodesGate', () => ({ NewNodeGate: () => null }));
jest.mock('@/app/nodes/[id]/components/NodeView', () => ({ NodeView: () => null }));

import { generateMetadata as vehiclesTab } from '@/app/license/[tokenId]/vehicles/page';
import { generateMetadata as apiKeysTab } from '@/app/license/[tokenId]/api-keys/page';
import { generateMetadata as list } from '@/app/license/[tokenId]/sharing/page';
import { generateMetadata as create } from '@/app/license/[tokenId]/sharing/new/page';
import { generateMetadata as edit } from '@/app/license/[tokenId]/sharing/[id]/page';
import { generateMetadata as vehicles } from '@/app/license/vehicles/[clientId]/page';
import { generateMetadata as licenses } from '@/app/licenses/layout';
import { generateMetadata as templates } from '@/app/templates/page';
import { generateMetadata as newTemplate } from '@/app/templates/new/page';
import { generateMetadata as home } from '@/app/page';
import { generateMetadata as nodes } from '@/app/nodes/page';
import { generateMetadata as newNode } from '@/app/nodes/new/layout';
import { generateMetadata as node } from '@/app/nodes/[id]/page';
import { generateMetadata as notFound } from '@/app/not-found';

describe('page titles', () => {
  it.each([
    ['license vehicles', vehiclesTab, 'License Details'],
    ['license API keys', apiKeysTab, 'License Details'],
    ['configurator list', list, 'Sharing configurations'],
    ['new configuration', create, 'New sharing configuration'],
    ['edit configuration', edit, 'Edit sharing configuration'],
    ['licensed vehicles', vehicles, 'Licensed vehicles'],
    ['licenses', licenses, 'Licenses'],
    ['templates', templates, 'Templates'],
    ['new template', newTemplate, 'New template'],
    ['nodes', nodes, 'Nodes'],
    ['new node', newNode, 'New node'],
    ['node', () => node({ params: Promise.resolve({ id: 'acme-fleet' }) }), 'acme-fleet'],
    // Not a node's name: the page says that there is none.
    ['no node', () => node({ params: Promise.resolve({ id: '%E0<b>' }) }), 'Nodes'],
    ['home', home, 'Home'],
    ['not found', notFound, '404'],
  ])('%s', async (_name, metadata, title) => {
    const resolved = typeof metadata === 'function' ? await metadata() : metadata;
    expect(resolved.title).toBe(`${title} | ${configuration.appName}`);
  });
});
