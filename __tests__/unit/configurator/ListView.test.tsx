import { render, screen } from '@testing-library/react';

jest.mock('@/hooks/useTeam', () => ({
  useTeam: () => ({ isOwner: true, ownerAddress: '0xABC' }),
}));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/app/license/[tokenId]/sharing/components/ConfigurationList', () => ({
  ConfigurationList: ({ owner }: { owner?: string }) => <p>{`list for ${owner}`}</p>,
}));
jest.mock('@/app/license/[tokenId]/sharing/components/RedirectUris/RedirectUris', () => ({
  RedirectUris: () => <h2>Redirect URIs</h2>,
}));
jest.mock('@/app/license/[tokenId]/sharing/components/Brand/Brand', () => ({
  Brand: () => <h2>Brands</h2>,
}));
import {
  LicenseShellProvider,
  type LicenseShellValue,
} from '@/app/license/[tokenId]/components/LicenseShellContext';
import { ListView } from '@/app/license/[tokenId]/sharing/components/ListView/ListView';

const view = (owner: string, uris: string[]) => {
  const summary = { tokenId: 42, clientId: '0xclient', owner, alias: 'Fleet' };
  const license = {
    ...summary,
    redirectURIs: { nodes: uris.map((uri) => ({ uri })) },
    signers: { nodes: [] },
  };
  return (
    <LicenseShellProvider
      value={{ tokenId: 42, license, summary } as unknown as LicenseShellValue}
    >
      <ListView />
    </LicenseShellProvider>
  );
};

const open = (owner: string, uris: string[] = ['https://app.test/callback']) =>
  render(view(owner, uris));

describe('ListView', () => {
  it("passes the license's owner down and offers New sharing configuration to them", () => {
    open('0xabc');
    expect(screen.getByText('list for 0xabc')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'New sharing configuration' }),
    ).toBeInTheDocument();
  });

  it('puts the configurations first, then the redirect URIs and brands they use', () => {
    open('0xabc');
    // Title sets role="h2" (not an ARIA role), so query the elements.
    const titles = Array.from(document.querySelectorAll('h2'), (h) => h.textContent);
    expect(titles).toEqual(['Sharing configurations', 'Redirect URIs', 'Brands']);
  });

  // Nothing can be saved without one, and the "add a redirect URI" links land here.
  it('puts Redirect URIs first on a license that has none', () => {
    open('0xabc', []);
    const titles = Array.from(document.querySelectorAll('h2'), (h) => h.textContent);
    expect(titles).toEqual(['Redirect URIs', 'Sharing configurations', 'Brands']);
  });

  it("doesn't move the card when the first redirect URI is added", () => {
    const { rerender } = open('0xabc', []);
    rerender(view('0xabc', ['https://app.test/callback']));
    const titles = Array.from(document.querySelectorAll('h2'), (h) => h.textContent);
    expect(titles).toEqual(['Redirect URIs', 'Sharing configurations', 'Brands']);
  });

  it('offers no New sharing configuration on a license another wallet owns', () => {
    open('0xother');
    expect(
      screen.queryByRole('button', { name: 'New sharing configuration' }),
    ).toBeNull();
  });
});
