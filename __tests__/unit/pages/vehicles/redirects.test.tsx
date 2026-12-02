import React from 'react';
import { render, screen } from '@testing-library/react';

const replace = jest.fn();
let params = new URLSearchParams('');
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace }),
  useSearchParams: () => params,
}));
jest.mock('@/components/Webhooks/hooks/useValidDeveloperLicenses', () => ({
  useValidDeveloperLicenses: jest.fn(),
}));
jest.mock('@/hooks/useGlobalAccount', () => ({ useGlobalAccount: jest.fn() }));
jest.mock('@/hooks/useIdentityQuery', () => ({ useIdentityQuery: jest.fn() }));
jest.mock('@/utils/featureFlags', () => ({
  TEMPLATE_EDITOR_ENABLED: false,
  TEAM_DATA_ACCESS_ENABLED: true,
}));
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));
import { toast } from 'sonner';
import { useValidDeveloperLicenses } from '@/components/Webhooks/hooks/useValidDeveloperLicenses';
import { useGlobalAccount } from '@/hooks/useGlobalAccount';
import { useIdentityQuery } from '@/hooks/useIdentityQuery';
import { LocalDeveloperLicense } from '@/types/webhook';
import { VehiclesRedirect } from '@/app/vehicles/components/VehiclesRedirect';
import { VehicleRedirect } from '@/app/vehicles/components/VehicleRedirect';
import { LicenseVehiclesRedirect } from '@/app/vehicles/components/LicenseVehiclesRedirect';

const lic = (clientId: string, tokenId: number) =>
  new LocalDeveloperLicense({
    alias: `License ${tokenId}`,
    clientId,
    tokenId,
    redirectURIs: { nodes: [{ uri: 'https://x' }] },
  });

const setLicenses = (
  licenses: LocalDeveloperLicense[],
  loading = false,
  all: { clientId: string; tokenId: number }[] = licenses as never,
) =>
  (useValidDeveloperLicenses as jest.Mock).mockReturnValue({
    developerLicenses: licenses,
    allLicenses: all,
    loading,
    error: undefined,
  });

const failedLicenses = () =>
  (useValidDeveloperLicenses as jest.Mock).mockReturnValue({
    developerLicenses: [],
    allLicenses: [],
    loading: false,
    error: new Error('boom'),
  });

const grantedTo = (...grantees: string[]) =>
  (useIdentityQuery as jest.Mock).mockReturnValue({
    loading: false,
    data: { vehicle: { sacds: { nodes: grantees.map((grantee) => ({ grantee })) } } },
  });

beforeEach(() => {
  replace.mockClear();
  (toast.error as jest.Mock).mockClear();
  params = new URLSearchParams('');
  (useGlobalAccount as jest.Mock).mockReturnValue({
    currentUser: { smartContractAddress: '0xowner' },
  });
});

describe('VehiclesRedirect', () => {
  it('goes to the license named in ?license=', () => {
    params = new URLSearchParams('license=0xABC');
    setLicenses([lic('0xdef', 7), lic('0xabc', 42)]);
    render(<VehiclesRedirect />);
    expect(replace).toHaveBeenCalledWith('/license/42/vehicles');
  });

  it('goes to the license in ?license= even when it has no redirect URI yet', () => {
    params = new URLSearchParams('license=0xabc');
    setLicenses([lic('0xdef', 7)], false, [
      { clientId: '0xdef', tokenId: 7 },
      { clientId: '0xabc', tokenId: 42 },
    ]);
    render(<VehiclesRedirect />);
    expect(replace).toHaveBeenCalledWith('/license/42/vehicles');
  });

  it('goes to the only license', () => {
    setLicenses([lic('0xabc', 42)]);
    render(<VehiclesRedirect />);
    expect(replace).toHaveBeenCalledWith('/license/42/vehicles');
  });

  it('goes to the license list when there are several', () => {
    setLicenses([lic('0xabc', 42), lic('0xdef', 7)]);
    render(<VehiclesRedirect />);
    expect(replace).toHaveBeenCalledWith('/licenses');
  });

  it("ignores a ?license= that is not the user's and applies the one-license rule", () => {
    params = new URLSearchParams('license=0xother');
    setLicenses([lic('0xabc', 42)]);
    render(<VehiclesRedirect />);
    expect(replace).toHaveBeenCalledWith('/license/42/vehicles');
  });

  it('does not redirect while licenses are loading', () => {
    setLicenses([], true);
    render(<VehiclesRedirect />);
    expect(replace).not.toHaveBeenCalled();
  });

  it('redirects once, however often it re-renders', () => {
    setLicenses([lic('0xabc', 42)]);
    const { rerender } = render(<VehiclesRedirect />);
    rerender(<VehiclesRedirect />);
    rerender(<VehiclesRedirect />);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('shows an error and does not redirect when the licenses fail to load', () => {
    failedLicenses();
    render(<VehiclesRedirect />);
    expect(
      screen.getByText('There was a problem fetching your developer licenses'),
    ).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('does not redirect until the user smart contract address is known', () => {
    (useGlobalAccount as jest.Mock).mockReturnValue({ currentUser: undefined });
    setLicenses([lic('0xabc', 42)]);
    render(<VehiclesRedirect />);
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('VehicleRedirect', () => {
  it('opens the vehicle under the ?license= license, keeping the other params', () => {
    params = new URLSearchParams('license=0xabc&subject=did:x&tab=raw');
    setLicenses([lic('0xabc', 42)]);
    grantedTo('0xabc');
    render(<VehicleRedirect tokenId="1234" />);
    expect(replace).toHaveBeenCalledWith(
      '/license/42/vehicles/1234?subject=did%3Ax&tab=raw',
    );
  });

  it('finds the license the vehicle is granted to when there is no ?license=', () => {
    setLicenses([lic('0xdef', 7), lic('0xabc', 42)]);
    grantedTo('0xABC');
    render(<VehicleRedirect tokenId="1234" />);
    expect(replace).toHaveBeenCalledWith('/license/42/vehicles/1234');
  });

  it('takes the first eligible license when several are granted', () => {
    setLicenses([lic('0xdef', 7), lic('0xabc', 42)]);
    grantedTo('0xabc', '0xdef');
    render(<VehicleRedirect tokenId="1234" />);
    expect(replace).toHaveBeenCalledWith('/license/7/vehicles/1234');
  });

  it('ignores a ?license= that is not a grantee', () => {
    params = new URLSearchParams('license=0xdef');
    setLicenses([lic('0xdef', 7), lic('0xabc', 42)]);
    grantedTo('0xabc');
    render(<VehicleRedirect tokenId="1234" />);
    expect(replace).toHaveBeenCalledWith('/license/42/vehicles/1234');
  });

  it('goes to the license list with a notice when none of the licenses is granted', () => {
    setLicenses([lic('0xdef', 7)]);
    grantedTo('0xabc');
    render(<VehicleRedirect tokenId="1234" />);
    expect(toast.error).toHaveBeenCalledWith(
      "This vehicle isn't shared with any of your licenses.",
    );
    expect(replace).toHaveBeenCalledWith('/licenses');
  });

  it('redirects and notifies once, however often it re-renders', () => {
    setLicenses([lic('0xabc', 42)]);
    grantedTo('0xabc');
    const found = render(<VehicleRedirect tokenId="1234" />);
    found.rerender(<VehicleRedirect tokenId="1234" />);
    expect(replace).toHaveBeenCalledTimes(1);
    found.unmount();
    replace.mockClear();
    setLicenses([lic('0xdef', 7)]);
    const notShared = render(<VehicleRedirect tokenId="1234" />);
    notShared.rerender(<VehicleRedirect tokenId="1234" />);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it('shows an error and does not redirect when the licenses fail to load', () => {
    failedLicenses();
    grantedTo('0xabc');
    render(<VehicleRedirect tokenId="1234" />);
    expect(
      screen.getByText('There was a problem fetching your developer licenses'),
    ).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('shows an error and does not redirect when the vehicle fails to load', () => {
    setLicenses([lic('0xabc', 42)]);
    (useIdentityQuery as jest.Mock).mockReturnValue({
      loading: false,
      data: undefined,
      error: new Error('boom'),
    });
    render(<VehicleRedirect tokenId="1234" />);
    expect(
      screen.getByText('Something went wrong loading this vehicle.'),
    ).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('treats a non-numeric token ID as not found, without querying', () => {
    setLicenses([lic('0xabc', 42)]);
    (useIdentityQuery as jest.Mock).mockReturnValue({ loading: false, data: undefined });
    render(<VehicleRedirect tokenId="abc" />);
    expect(useIdentityQuery).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ skip: true }),
    );
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith('No vehicle has token ID abc.');
    expect(replace).toHaveBeenCalledWith('/licenses');
  });

  it('says the vehicle does not exist, not that it is unshared, when Identity has none', () => {
    setLicenses([lic('0xabc', 42)]);
    (useIdentityQuery as jest.Mock).mockReturnValue({
      loading: false,
      data: { vehicle: null },
    });
    render(<VehicleRedirect tokenId="1234" />);
    expect(toast.error).toHaveBeenCalledWith('No vehicle has token ID 1234.');
    expect(replace).toHaveBeenCalledWith('/licenses');
  });

  it('does not redirect while the vehicle or the licenses are loading', () => {
    setLicenses([lic('0xabc', 42)]);
    (useIdentityQuery as jest.Mock).mockReturnValue({ loading: true, data: undefined });
    const { unmount } = render(<VehicleRedirect tokenId="1234" />);
    unmount();
    setLicenses([], true);
    grantedTo('0xabc');
    render(<VehicleRedirect tokenId="1234" />);
    expect(replace).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe('LicenseVehiclesRedirect', () => {
  it('goes to the license that has the client ID', () => {
    (useIdentityQuery as jest.Mock).mockReturnValue({
      loading: false,
      data: { developerLicense: { tokenId: 42, alias: 'A', clientId: '0xabc' } },
    });
    render(<LicenseVehiclesRedirect clientId="0xabc" />);
    expect(replace).toHaveBeenCalledWith('/license/42/vehicles');
  });

  it('says so, and links to the licenses, when the client ID is unknown', () => {
    (useIdentityQuery as jest.Mock).mockReturnValue({
      loading: false,
      data: { developerLicense: null },
    });
    render(<LicenseVehiclesRedirect clientId="0xnope" />);
    expect(screen.getByText("We couldn't find that license.")).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/licenses');
    expect(replace).not.toHaveBeenCalled();
  });

  it('redirects once, however often it re-renders', () => {
    (useIdentityQuery as jest.Mock).mockReturnValue({
      loading: false,
      data: { developerLicense: { tokenId: 42, alias: 'A', clientId: '0xabc' } },
    });
    const { rerender } = render(<LicenseVehiclesRedirect clientId="0xabc" />);
    rerender(<LicenseVehiclesRedirect clientId="0xabc" />);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('does not redirect while loading', () => {
    (useIdentityQuery as jest.Mock).mockReturnValue({ loading: true, data: undefined });
    render(<LicenseVehiclesRedirect clientId="0xabc" />);
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
