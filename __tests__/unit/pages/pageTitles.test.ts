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
jest.mock('@/app/license/[tokenId]/branding/components/BrandingTab', () => ({
  BrandingTab: () => null,
}));
jest.mock('@/app/license/[tokenId]/access/components/AccessTab', () => ({
  AccessTab: () => null,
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

import { generateMetadata as vehiclesTab } from '@/app/license/[tokenId]/vehicles/page';
import { generateMetadata as brandingTab } from '@/app/license/[tokenId]/branding/page';
import { generateMetadata as accessTab } from '@/app/license/[tokenId]/access/page';
import { generateMetadata as list } from '@/app/license/[tokenId]/sharing/page';
import { generateMetadata as create } from '@/app/license/[tokenId]/sharing/new/page';
import { generateMetadata as edit } from '@/app/license/[tokenId]/sharing/[id]/page';
import { generateMetadata as vehicles } from '@/app/license/vehicles/[clientId]/page';
import { generateMetadata as licenses } from '@/app/licenses/layout';
import { generateMetadata as templates } from '@/app/templates/page';
import { generateMetadata as newTemplate } from '@/app/templates/new/page';
import { generateMetadata as home } from '@/app/page';
import { generateMetadata as notFound } from '@/app/not-found';

describe('page titles', () => {
  it.each([
    ['license vehicles', vehiclesTab, 'License Details'],
    ['license branding', brandingTab, 'License Details'],
    ['license access', accessTab, 'License Details'],
    ['configurator list', list, 'Sharing configurations'],
    ['new configuration', create, 'New sharing configuration'],
    ['edit configuration', edit, 'Edit sharing configuration'],
    ['licensed vehicles', vehicles, 'Licensed vehicles'],
    ['licenses', licenses, 'Licenses'],
    ['templates', templates, 'Templates'],
    ['new template', newTemplate, 'New template'],
    ['home', home, 'Home'],
    ['not found', notFound, '404'],
  ])('%s', async (_name, metadata, title) => {
    const resolved = typeof metadata === 'function' ? await metadata() : metadata;
    expect(resolved.title).toBe(`${title} | ${configuration.appName}`);
  });
});
