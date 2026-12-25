import { screen } from '@testing-library/react';

const access = jest.fn();
jest.mock('@/hooks/queries/useNodes', () => ({
  ...jest.requireActual('@/hooks/queries/useNodes'),
  useNodesAccess: () => access(),
}));

import { NodesList } from '@/app/nodes/components/NodesList';
import {
  byoNode,
  managedNode,
  mockApi,
  NO_PRICE,
  refusal,
  renderWithQuery,
  whole,
} from '@/app/nodes/__fixtures__/nodes';

const northwind = byoNode({
  id: 'northwind',
  hosts: [{ service: 'dq', url: 'https://dq.nodes.northwind.io' }],
});
const acme = byoNode({ state: 'deploying', hosts: [], release: null });
const originalFetch = global.fetch;

const show = (nodes: unknown, allowed = true) => {
  access.mockReturnValue({ allowed, hasNodes: true, isLoading: false });
  mockApi({ 'GET /api/nodes': nodes });
  return renderWithQuery(<NodesList />);
};

describe('nodes list', () => {
  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('lists each node with its status, address and release', async () => {
    show([northwind, acme, managedNode()]);
    expect(await screen.findByRole('link', { name: 'northwind' })).toHaveAttribute(
      'href',
      '/nodes/northwind',
    );
    expect(screen.getByRole('link', { name: 'acme-fleet' })).toHaveAttribute(
      'href',
      '/nodes/acme-fleet',
    );
    // Once in its column, once under the name for phones.
    expect(screen.getAllByText(whole('dq.nodes.northwind.io'))).toHaveLength(2);
    expect(screen.getAllByText(whole('dq.demo-lab.dimonodes.net'))).toHaveLength(2);
    // No services yet: the hostname it will answer at.
    expect(screen.getAllByText(whole('nodes.acme.com'))).toHaveLength(2);
    expect(screen.getAllByText('Running')).toHaveLength(4);
    expect(screen.getAllByText('Deploying')).toHaveLength(2);
    expect(screen.getAllByText('2026.12.18')).toHaveLength(2);
    expect(screen.getAllByText(whole('Your AWS account, us-east-2'))).toHaveLength(2);
    expect(screen.getByText(whole('DIMO cloud, us-west-2'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Deploy a node' })).toHaveAttribute(
      'href',
      '/nodes/new',
    );
  });

  it('flags a node whose hostname moved', async () => {
    show([{ ...northwind, hostnameState: 'moved' }]);
    expect(await screen.findAllByText('Records gone')).toHaveLength(2);
  });

  it('says when a node will be deleted, until that has started', async () => {
    const exportUntil = '2027-01-21T12:00:00Z';
    const { unmount } = show([managedNode({ exportUntil })]);
    expect(await screen.findAllByText('Will be deleted Jan 21, 2027')).toHaveLength(2);
    unmount();
    show([managedNode({ exportUntil, state: 'destroying' })]);
    expect(await screen.findAllByText('Deleting')).toHaveLength(2);
    expect(screen.queryByText(/Will be deleted/)).toBeNull();
  });

  it('shows the empty state with Deploy a node', async () => {
    show([]);
    expect(await screen.findByText('No nodes yet')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Deploy a node' })).toHaveLength(1);
  });

  it('hides Deploy a node for a de-listed owner and still lists their nodes', async () => {
    show([northwind], false);
    expect(await screen.findByText('northwind')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Deploy a node' })).toBeNull();
    expect(
      screen.getByText(/You can still manage the ones you have/),
    ).toBeInTheDocument();
  });

  it('shows an error line when the list fails', async () => {
    show(refusal(503, 'unavailable'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Your nodes didn't load. Nodes are temporarily unavailable.",
    );
    expect(screen.queryByText('No nodes yet')).toBeNull();
  });

  it('never shows a price', async () => {
    const { container } = show([northwind, managedNode()]);
    await screen.findByText('northwind');
    expect(container.textContent).not.toMatch(NO_PRICE);
  });
});
