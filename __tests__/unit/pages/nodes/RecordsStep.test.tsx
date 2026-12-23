import React from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import { RecordsStep } from '@/app/nodes/[id]/components/RecordsStep';
import {
  byoNode,
  mockApi,
  records,
  refusal,
  renderWithQuery,
} from '@/app/nodes/__fixtures__/nodes';

const CHECK = 'POST /api/nodes/acme-fleet/records/check';
const RETIRE = 'POST /api/nodes/acme-fleet/retire';
const node = (certificate: 'found' | 'missing' = 'missing') =>
  byoNode({
    state: 'pending-records',
    hostnameState: 'pending',
    records: records('acme-fleet', 'nodes.acme.com', certificate),
  });
const originalFetch = global.fetch;

describe('DNS records step', () => {
  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('Next is disabled until all three records are found', () => {
    mockApi({});
    const { rerender } = renderWithQuery(<RecordsStep node={node()} />);
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    rerender(<RecordsStep node={node('found')} />);
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
  });

  it('warns about doubled names and an unfinished setup', () => {
    renderWithQuery(<RecordsStep node={node()} />);
    expect(screen.getByText(/leave your domain off the end/)).toBeInTheDocument();
    expect(screen.getByText(/left unfinished for 14 days/)).toBeInTheDocument();
  });

  it('Check now posts records/check', async () => {
    const { sent } = mockApi({ [CHECK]: {} });
    renderWithQuery(<RecordsStep node={node()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }));
    await waitFor(() => expect(sent(CHECK)).toEqual([{}]));
  });

  it('Check now disables for 60 seconds after a 429 and shows Try again in a minute', async () => {
    jest.useFakeTimers();
    try {
      mockApi({ [CHECK]: refusal(429, 'rate-limited') });
      renderWithQuery(<RecordsStep node={node()} />);
      const check = () => screen.getByRole('button', { name: 'Check now' });
      fireEvent.click(check());
      await act(() => jest.advanceTimersByTimeAsync(10));
      expect(check()).toBeDisabled();
      expect(screen.getByRole('alert')).toHaveTextContent('Try again in a minute.');
      await act(() => jest.advanceTimersByTimeAsync(59_000));
      expect(check()).toBeDisabled();
      await act(() => jest.advanceTimersByTimeAsync(1_000));
      expect(check()).toBeEnabled();
      expect(screen.queryByRole('alert')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('says when setup has moved on', async () => {
    mockApi({ [CHECK]: refusal(409, 'wrong-state') });
    renderWithQuery(<RecordsStep node={node()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Setup has moved past the DNS check.',
    );
    expect(screen.getByRole('button', { name: 'Check now' })).toBeEnabled();
  });

  it('Cancel setup retires the node after confirming', async () => {
    const { writes } = mockApi({ [RETIRE]: {} });
    renderWithQuery(<RecordsStep node={node()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel setup' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Cancel the setup of acme-fleet?')).toBeVisible();
    expect(writes()).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/nodes'));
    expect(writes()).toEqual([RETIRE]);
  });

  it('a refused cancel stays open with the reason', async () => {
    mockApi({ [RETIRE]: refusal(409, 'wrong-state') });
    renderWithQuery(<RecordsStep node={node()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel setup' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "This node can't be removed right now.",
    );
    expect(push).not.toHaveBeenCalled();
  });

  it("a BYO node's records never name the managed domain", () => {
    const { container } = renderWithQuery(<RecordsStep node={node()} />);
    expect(container).toHaveTextContent('edge.acme-fleet.node-delegation.net');
    expect(container).toHaveTextContent('_acme-challenge.acme-fleet.node-delegation.net');
    expect(container.textContent).not.toMatch(/dimonodes\.net/);
  });
});
