import { render, screen } from '@testing-library/react';

jest.mock('@/app/license/[tokenId]/api-keys/components/Signers/Signers', () => ({
  Signers: () => <h2>API keys</h2>,
}));
jest.mock(
  '@/app/license/[tokenId]/api-keys/components/DeveloperJwts/DeveloperJwts',
  () => ({
    DeveloperJwts: () => <h2>Developer JWTs</h2>,
  }),
);
import {
  LicenseShellProvider,
  type LicenseShellValue,
} from '@/app/license/[tokenId]/components/LicenseShellContext';
import { ApiKeysTab } from '@/app/license/[tokenId]/api-keys/components/ApiKeysTab';

const open = ({ isOwner, uris }: { isOwner: boolean; uris: string[] }) => {
  const license = {
    redirectURIs: { nodes: uris.map((uri) => ({ uri })) },
    signers: { nodes: [] },
  };
  render(
    <LicenseShellProvider
      value={{ tokenId: 42, license, isOwner } as unknown as LicenseShellValue}
    >
      <ApiKeysTab />
    </LicenseShellProvider>,
  );
};

const NOTICE =
  'Developer JWTs are issued for a redirect URI, and this license has none yet. Add one on the Sharing tab.';

describe('ApiKeysTab', () => {
  it('tells an owner with no redirect URI why JWTs are off, and links to Sharing', () => {
    open({ isOwner: true, uris: [] });
    expect(screen.getByRole('status')).toHaveTextContent(NOTICE);
    expect(screen.getByRole('link', { name: 'Sharing tab' })).toHaveAttribute(
      'href',
      '/license/42/sharing',
    );
  });

  it('says nothing once the license has a redirect URI', () => {
    open({ isOwner: true, uris: ['https://app.test/callback'] });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says nothing to a member, who cannot add one', () => {
    open({ isOwner: false, uris: [] });
    expect(screen.queryByRole('status')).toBeNull();
  });
});
