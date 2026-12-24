import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';

const flags = { NODES_ZONE: 'dimonodes.net' };
jest.mock('@/utils/featureFlags', () => ({
  get NODES_ZONE() {
    return flags.NODES_ZONE;
  },
}));
const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
const account = {
  currentUser: { email: 'owner@example.com' } as { email: string } | null,
};
jest.mock('@/hooks/useGlobalAccount', () => ({
  useGlobalAccount: () => ({ ...account, validateCurrentSession: async () => null }),
}));

import { ManagedSetup } from '@/app/nodes/new/managed/components/ManagedSetup';
import {
  mockApi,
  NO_PRICE,
  refusal,
  renderWithQuery,
  whole,
} from '@/app/nodes/__fixtures__/nodes';

const CREATE = 'POST /api/nodes';
const originalFetch = global.fetch;
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const deploy = () => fireEvent.click(screen.getByRole('button', { name: 'Deploy node' }));

describe('managed setup', () => {
  beforeEach(() => {
    flags.NODES_ZONE = 'dimonodes.net';
    account.currentUser = { email: 'owner@example.com' };
  });
  afterAll(() => {
    global.fetch = originalFetch;
  });

  it("previews the addresses from the name on DIMO's node domain", () => {
    const { container } = renderWithQuery(<ManagedSetup />);
    type('Node name', 'demo-lab');
    expect(screen.getByText(whole('dq.demo-lab.dimonodes.net'))).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/dimo\.xyz|cloudflare/i);
  });

  it('shows no address preview when the node domain is not configured', () => {
    flags.NODES_ZONE = '';
    const { container } = renderWithQuery(<ManagedSetup />);
    type('Node name', 'demo-lab');
    expect(container.textContent).not.toMatch(/dq\./);
    expect(
      screen.getByText("Your node's addresses show here once it's created."),
    ).toBeInTheDocument();
  });

  it('defaults the notice email to the account email and requires one', async () => {
    const { writes } = mockApi({});
    renderWithQuery(<ManagedSetup />);
    expect(screen.getByLabelText('Email for node notices')).toHaveValue(
      'owner@example.com',
    );
    type('Node name', 'demo-lab');
    type('Email for node notices', '');
    deploy();
    expect(await screen.findByText('Enter an email address.')).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it('fills in the account email when it loads late, but keeps a typed one', () => {
    account.currentUser = null;
    const { rerender } = renderWithQuery(<ManagedSetup />);
    const email = screen.getByLabelText('Email for node notices');
    expect(email).toHaveValue('');
    account.currentUser = { email: 'owner@example.com' };
    rerender(<ManagedSetup />);
    expect(email).toHaveValue('owner@example.com');
    type('Email for node notices', 'ops@acme.com');
    account.currentUser = { email: 'other@dimo.org' };
    rerender(<ManagedSetup />);
    expect(email).toHaveValue('ops@acme.com');
  });

  it('posts managed aws with the chosen region and email and opens the node', async () => {
    const { sent } = mockApi({
      [CREATE]: { nodeId: 'demo-lab', records: [], connect: {} },
    });
    renderWithQuery(<ManagedSetup />);
    type('Node name', 'demo-lab');
    type('Region', 'us-west-2');
    deploy();
    await waitFor(() => expect(push).toHaveBeenCalledWith('/nodes/demo-lab'));
    expect(sent(CREATE)).toEqual([
      {
        nodeId: 'demo-lab',
        mode: 'managed',
        cloud: 'aws',
        region: 'us-west-2',
        notifyEmail: 'owner@example.com',
      },
    ]);
  });

  it('shows the id-taken error under the name', async () => {
    mockApi({ [CREATE]: refusal(409, 'id-taken') });
    renderWithQuery(<ManagedSetup />);
    type('Node name', 'demo-lab');
    deploy();
    expect(
      await screen.findByText('That name is taken or reserved. Pick another.'),
    ).toHaveClass('error-message');
    expect(screen.getByLabelText('Node name')).toHaveAttribute('aria-invalid', 'true');
    expect(push).not.toHaveBeenCalled();
  });

  it('shows a refused field under that field', async () => {
    mockApi({ [CREATE]: refusal(400, 'invalid', { field: 'notifyEmail' }) });
    renderWithQuery(<ManagedSetup />);
    type('Node name', 'demo-lab');
    deploy();
    expect(await screen.findByText(/DIMO didn't accept this value/)).toHaveClass(
      'error-message',
    );
  });

  // The limit can be the whole fleet's, and a deleted node counts for a month more.
  it('at the limit of live nodes, never says to delete one', async () => {
    mockApi({ [CREATE]: refusal(409, 'limit-reached') });
    renderWithQuery(<ManagedSetup />);
    type('Node name', 'demo-lab');
    deploy();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "DIMO can't create another node on its cloud for you right now. A deleted node still counts until its AWS account is closed, which takes more than 30 days. If you need a node sooner, email developer-support@dimo.org.",
    );
  });

  it.each([
    'node limit reached: one owner can make 5 managed node(s) in 30 days, deleted ones included. You can make the next one from 2027-01-04 on',
    'node limit reached: DIMO has made as many managed nodes as it can in 30 days. You can make one from 2027-01-04 on',
  ])('says when the next one can be made, not to delete one: %s', async (message) => {
    mockApi({ [CREATE]: refusal(409, 'limit-reached', { message }) });
    renderWithQuery(<ManagedSetup />);
    type('Node name', 'demo-lab');
    deploy();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/until January 4, 2027/);
    expect(alert).not.toHaveTextContent(/no longer need/);
  });

  it('offers no Google Cloud option and never shows a price', () => {
    const { container } = renderWithQuery(<ManagedSetup />);
    expect(screen.queryByRole('button', { name: /Google Cloud/ })).toBeNull();
    expect(screen.getByText('Google Cloud is coming later.')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(NO_PRICE);
  });
});
