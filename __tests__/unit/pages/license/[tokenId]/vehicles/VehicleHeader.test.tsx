import { render, screen } from '@testing-library/react';
import {
  VehicleHeader,
  vehicleName,
} from '@/app/license/[tokenId]/vehicles/[vehicleTokenId]/components/VehicleHeader';
import type { VehicleDetail } from '@/services/subjects/graph';

const vehicle = {
  tokenId: 1234,
  owner: '0x9f1e2d3c4b5a69788796a5b4c3d2e1f0a9b8c7d6',
  mintedAt: '2026-04-11T09:00:00Z',
  definition: { make: 'Toyota', model: 'Camry', year: 2020 },
} as unknown as VehicleDetail;

describe('VehicleHeader', () => {
  it('shows the name and token id, without a breadcrumb or license picker', () => {
    render(<VehicleHeader vehicle={vehicle} otherLicenses={[]} />);
    expect(
      screen.getByRole('heading', { name: 'Toyota Camry 2020' }),
    ).toBeInTheDocument();
    expect(screen.getByText('#1234')).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByText('Also shared with')).toBeNull();
  });

  it('lists the other licenses the vehicle is shared with as links', () => {
    render(
      <VehicleHeader
        vehicle={vehicle}
        otherLicenses={[
          { tokenId: 7, label: 'Other App' },
          { tokenId: 9, label: 'Third App' },
        ]}
      />,
    );
    expect(screen.getByText('Also shared with')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Other App' })).toHaveAttribute(
      'href',
      '/license/7/vehicles/1234',
    );
    expect(screen.getByRole('link', { name: 'Third App' })).toHaveAttribute(
      'href',
      '/license/9/vehicles/1234',
    );
  });

  it('names a vehicle without a definition by its token id', () => {
    const t = (key: string, values?: Record<string, string>) =>
      `${key}:${values?.tokenId}`;
    expect(vehicleName({ ...vehicle, definition: null } as never, t as never)).toBe(
      'header.fallbackName:1234',
    );
  });
});
