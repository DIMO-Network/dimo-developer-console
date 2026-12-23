import React from 'react';
import { act, screen } from '@testing-library/react';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));

import { NodeView } from '@/app/nodes/[id]/components/NodeView';
import {
  byoNode,
  connection,
  managedNode,
  mockApi,
  nodeRoutes,
  records,
  refusal,
  renderWithQuery,
  run,
  whole,
} from '@/app/nodes/__fixtures__/nodes';
import type { Node as DimoNode, NodeState, RunWithEvents } from '@/types/node';

const originalFetch = global.fetch;
const show = (node: DimoNode, runs: RunWithEvents[] = []) => {
  const api = mockApi(nodeRoutes(node, runs));
  renderWithQuery(<NodeView id={node.id} />);
  return api;
};

describe('node page', () => {
  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('pending-records shows the records screen', async () => {
    show(
      byoNode({
        state: 'pending-records',
        records: records('acme-fleet', 'nodes.acme.com', 'missing'),
      }),
    );
    expect(
      await screen.findByText(whole('DNS records for nodes.acme.com')),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check now' })).toBeInTheDocument();
  });

  it('byo pending-connect shows the connect screen', async () => {
    show(byoNode({ state: 'pending-connect' }));
    expect(
      await screen.findByRole('button', { name: 'Get a new setup link' }),
    ).toBeInTheDocument();
  });

  it.each([
    ['deploying', byoNode({ state: 'deploying' }), 'Deploying acme-fleet'],
    ['destroying', byoNode({ state: 'destroying' }), 'Deleting acme-fleet'],
    [
      'managed pending-connect',
      managedNode({ state: 'pending-connect' }),
      'Preparing an AWS account for your node',
    ],
  ])('%s shows progress', async (_name, node, text) => {
    show(node);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('running shows the node page', async () => {
    show(byoNode());
    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeInTheDocument();
  });

  const above = (first: HTMLElement, second: HTMLElement) =>
    !!(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

  it.each([
    [
      'needs-connection-update',
      byoNode({ state: 'needs-connection-update' }),
      'Update your connection',
    ],
    [
      'a BYO disconnected node',
      byoNode({ state: 'disconnected' }),
      'Reconnect your runner',
    ],
  ])('%s shows its panel above the node page', async (_name, node, title) => {
    show(node);
    const panel = await screen.findByRole('heading', { name: title });
    expect(above(panel, screen.getByRole('heading', { name: 'Overview' }))).toBe(true);
  });

  it('a failed BYO node whose runner is gone shows Reconnect your runner and the failure banner', async () => {
    show(
      byoNode({
        state: 'failed',
        release: null,
        connection: connection({ state: 'disconnected' }),
      }),
      [run({ state: 'failed', message: 'it broke' })],
    );
    const banner = await screen.findByRole('heading', { name: 'Create failed' });
    const panel = screen.getByRole('heading', { name: 'Reconnect your runner' });
    expect(above(panel, banner)).toBe(true);
  });

  it('an unknown state shows the node page with the raw state', async () => {
    show(byoNode({ state: 'hibernating' as NodeState }));
    expect(await screen.findByText('Hibernating')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Overview' })).toBeInTheDocument();
  });

  it('shows Node not found on 404', async () => {
    mockApi({});
    renderWithQuery(<NodeView id="acme-fleet" />);
    expect(await screen.findByText('Node not found.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to nodes' })).toHaveAttribute(
      'href',
      '/nodes',
    );
  });

  it('says so when the node could not be loaded', async () => {
    mockApi({ 'GET /api/nodes/acme-fleet': refusal(503, 'unavailable') });
    renderWithQuery(<NodeView id="acme-fleet" />);
    expect(
      await screen.findByText('Nodes are temporarily unavailable.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('shows the stale note after a failed refresh', async () => {
    jest.useFakeTimers();
    try {
      const node = byoNode({ state: 'pending-connect' });
      let failing = false;
      mockApi({
        'GET /api/nodes/acme-fleet': () => (failing ? refusal(502, 'unreachable') : node),
      });
      renderWithQuery(<NodeView id="acme-fleet" />);
      await act(() => jest.advanceTimersByTimeAsync(10));
      expect(screen.queryByText(/Couldn't refresh/)).toBeNull();
      failing = true;
      await act(() => jest.advanceTimersByTimeAsync(5010));
      expect(screen.getByText(/Couldn't refresh, showing data from/)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Get a new setup link' }),
      ).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });
});
