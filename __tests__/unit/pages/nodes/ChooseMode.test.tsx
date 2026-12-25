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

  it('is one stop for Tab, and the arrow keys choose', () => {
    render(<ChooseMode />);
    const [managed, own] = [card(/On DIMO's cloud/), card(/In your cloud/)];
    const stops = () => [managed, own].map(({ tabIndex }) => tabIndex);
    expect(stops()).toEqual([0, -1]);
    managed.focus();
    fireEvent.keyDown(managed, { key: 'ArrowDown' });
    expect(own).toHaveFocus();
    expect(own).toBeChecked();
    expect(stops()).toEqual([-1, 0]);
    fireEvent.keyDown(own, { key: 'ArrowRight' });
    expect(managed).toHaveFocus();
    expect(managed).toBeChecked();
    fireEvent.keyDown(managed, { key: 'ArrowUp' });
    expect(own).toBeChecked();
    fireEvent.keyDown(own, { key: 'ArrowLeft' });
    expect(managed).toBeChecked();
  });

  it.each(['altKey', 'ctrlKey', 'metaKey'])(
    'leaves an arrow key with %s to the browser',
    (modifier) => {
      render(<ChooseMode />);
      const managed = card(/On DIMO's cloud/);
      managed.focus();
      // False when something prevented the default: Alt+Left goes back.
      expect(fireEvent.keyDown(managed, { key: 'ArrowLeft', [modifier]: true })).toBe(
        true,
      );
      expect(managed).toHaveFocus();
      expect(managed).not.toBeChecked();
    },
  );

  it('the arrow keys pass over a card that is off', () => {
    flags.NODES_MANAGED_ENABLED = false;
    render(<ChooseMode />);
    const own = card(/In your cloud/);
    expect(own.tabIndex).toBe(0);
    own.focus();
    fireEvent.keyDown(own, { key: 'ArrowDown' });
    expect(own).toHaveFocus();
    expect(own).toBeChecked();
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
