import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

const flags = { NODES_MANAGED_ENABLED: true };
jest.mock('@/utils/featureFlags', () => ({
  get NODES_MANAGED_ENABLED() {
    return flags.NODES_MANAGED_ENABLED;
  },
}));
const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import { ChooseMode } from '@/app/nodes/new/components/ChooseMode';

const card = (name: RegExp) => screen.getByRole('radio', { name });
const next = () => screen.getByRole('button', { name: 'Next' });

describe('where a node runs', () => {
  beforeEach(() => {
    flags.NODES_MANAGED_ENABLED = true;
  });

  it('Next is disabled until a mode is chosen', () => {
    render(<ChooseMode />);
    expect(next()).toBeDisabled();
    fireEvent.click(card(/In your cloud/));
    expect(card(/In your cloud/)).toHaveAttribute('aria-checked', 'true');
    expect(next()).toBeEnabled();
  });

  it('choosing your cloud and Next goes to /nodes/new/byo', () => {
    render(<ChooseMode />);
    fireEvent.click(card(/In your cloud/));
    expect(screen.getByText('DNS records')).toBeInTheDocument();
    fireEvent.click(next());
    expect(push).toHaveBeenCalledWith('/nodes/new/byo');
  });

  it("choosing DIMO's cloud goes to /nodes/new/managed when managed is on", () => {
    render(<ChooseMode />);
    fireEvent.click(card(/On DIMO's cloud/));
    expect(screen.getByText('Name and region')).toBeInTheDocument();
    fireEvent.click(next());
    expect(push).toHaveBeenCalledWith('/nodes/new/managed');
  });

  it('the managed card is disabled when managed is off', () => {
    flags.NODES_MANAGED_ENABLED = false;
    render(<ChooseMode />);
    expect(card(/On DIMO's cloud/)).toBeDisabled();
    expect(screen.getByText('Coming soon')).toBeInTheDocument();
  });

  it('never mentions dimo.xyz or Cloudflare', () => {
    const { container } = render(<ChooseMode />);
    expect(container.textContent).not.toMatch(/dimo\.xyz|cloudflare/i);
  });
});
