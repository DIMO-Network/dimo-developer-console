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

const open = (owner: string) => {
  const summary = { tokenId: 42, clientId: '0xclient', owner, alias: 'Fleet' };
  render(
    <LicenseShellProvider
      value={{ tokenId: 42, license: summary, summary } as unknown as LicenseShellValue}
    >
      <ListView />
    </LicenseShellProvider>,
  );
};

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

  it('offers no New sharing configuration on a license another wallet owns', () => {
    open('0xother');
    expect(
      screen.queryByRole('button', { name: 'New sharing configuration' }),
    ).toBeNull();
  });
});
