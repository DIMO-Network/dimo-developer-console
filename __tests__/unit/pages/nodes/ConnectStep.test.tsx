import React from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import { ConnectStep } from '@/app/nodes/[id]/components/ConnectStep';
import {
  byoNode,
  connection,
  GCP_BASE,
  gcpNode,
  mockApi,
  refusal,
  renderWithQuery,
} from '@/app/nodes/__fixtures__/nodes';
import { nodeKeys } from '@/hooks/queries/useNodes';
import type { ConnectInfo, Node } from '@/types/node';

const HOME =
  'https://us-east-2.console.aws.amazon.com/cloudformation/home?region=us-east-2';
const QUICK = `${HOME}#/stacks/create/review?stackName=dimo-node-acme-fleet&param_EnrollmentToken=t1`;
const UPDATE = `${HOME}#/stacks/update/template?stackId=dimo-node-acme-fleet&param_JobSigningPublicKey=K3`;
const shell = (branch: string, repo = 'dimo-node-runner') =>
  `https://shell.cloud.google.com/cloudshell/editor?cloudshell_git_repo=${encodeURIComponent(`https://github.com/DIMO-Network/${repo}`)}&cloudshell_git_branch=${branch}&show=terminal`;

const CONNECT = 'POST /api/nodes/acme-fleet/connect';
const RETIRE = 'POST /api/nodes/acme-fleet/retire';
const originalFetch = global.fetch;

const pending = (over: Partial<Node> = {}) =>
  byoNode({
    state: 'pending-connect',
    aws: { accountId: null, stackName: 'dimo-node-acme-fleet' },
    connection: connection({ state: 'not-connected', lastPollAt: null }),
    ...over,
  });
const pendingGcp = () =>
  gcpNode({
    state: 'pending-connect',
    connection: connection({ state: 'not-connected', lastPollAt: null }),
  });

/** The setup page, as this browser sees it right after creating the node. */
const withLink = (node: Node, connect: ConnectInfo) => {
  const view = renderWithQuery(<div />);
  view.client.setQueryData(nodeKeys.connect(node.id), { enrollmentToken: 't1', connect });
  view.rerender(<ConnectStep node={node} mode="connect" />);
  return view;
};
const link = (name: string) => screen.getByRole('link', { name });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const command = () => document.querySelector('.copyable-row p')!.textContent;
const BAD_LINK = /This link doesn't look right/;

afterAll(() => {
  global.fetch = originalFetch;
});

describe('connect', () => {
  it('uses the quick-create link from creation without calling connect', () => {
    const { writes } = mockApi({});
    withLink(pending(), { awsQuickCreateURL: QUICK });
    const open = link('Open AWS console');
    expect(open).toHaveAttribute('href', QUICK);
    expect(open).toHaveAttribute('target', '_blank');
    expect(open.getAttribute('rel')).toContain('noopener');
    expect(writes()).toEqual([]);
  });

  it('never mints a link on mount in pending-connect', () => {
    const { writes } = mockApi({ [CONNECT]: { connect: { awsQuickCreateURL: QUICK } } });
    for (let load = 0; load < 2; load += 1) {
      const { unmount } = renderWithQuery(
        <ConnectStep node={pending()} mode="connect" />,
      );
      expect(
        screen.getByRole('button', { name: 'Get a new setup link' }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/cancels any setup link you already opened/),
      ).toBeInTheDocument();
      unmount();
    }
    expect(writes()).toEqual([]);
  });

  it('asks node-control for a fresh link only on click', async () => {
    const { sent } = mockApi({ [CONNECT]: { connect: { awsQuickCreateURL: QUICK } } });
    renderWithQuery(<ConnectStep node={pending()} mode="connect" />);
    click('Get a new setup link');
    expect(await screen.findByRole('link', { name: 'Open AWS console' })).toHaveAttribute(
      'href',
      QUICK,
    );
    expect(sent(CONNECT)).toEqual([{}]);
  });

  it('offers to try again when the link did not come', async () => {
    const { sent } = mockApi({ [CONNECT]: refusal(503, 'unavailable') });
    renderWithQuery(<ConnectStep node={pending()} mode="connect" />);
    click('Get a new setup link');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Nodes are temporarily unavailable.',
    );
    click('Try again');
    await waitFor(() => expect(sent(CONNECT)).toHaveLength(2));
  });

  it('says the AWS link carries a one-time token', () => {
    withLink(pending(), { awsQuickCreateURL: QUICK });
    expect(
      screen.getByText(/carries a one-time setup token, valid for 24 hours/),
    ).toBeInTheDocument();
  });

  it('refuses a link that is not the AWS console', () => {
    withLink(pending(), { awsQuickCreateURL: 'https://evil.io/#/stacks/create/review' });
    expect(screen.getByRole('button', { name: 'Open AWS console' })).toBeDisabled();
    expect(screen.queryByRole('link', { name: 'Open AWS console' })).toBeNull();
    expect(screen.getByText(BAD_LINK)).toHaveTextContent('developer-support@dimo.org');
    expect(document.body.innerHTML).not.toContain('evil.io');
  });

  it('shows Open in Cloud Shell at the runner tag and the command to run inside it', () => {
    withLink(pendingGcp(), {
      gcpCloudShellURL: shell('runner-v2'),
      gcpCloudShellCommand: `${GCP_BASE} -token t1`,
    });
    expect(link('Open in Cloud Shell')).toHaveAttribute('href', shell('runner-v2'));
    expect(command()).toBe(`${GCP_BASE} -token t1`);
    expect(screen.getByText('gcloud auth login')).toBeInTheDocument();
    expect(
      screen.getByText(/delete not allowed; DIMO support access off/),
    ).toBeInTheDocument();
  });

  it.each([
    undefined,
    'https://evil.io/cloudshell/editor',
    shell('runner-v2', 'dimo-node'),
  ])('disables Open in Cloud Shell for %s', (gcpCloudShellURL) => {
    withLink(pendingGcp(), { gcpCloudShellURL, gcpCloudShellCommand: GCP_BASE });
    expect(screen.getByRole('button', { name: 'Open in Cloud Shell' })).toBeDisabled();
    expect(screen.getByText(BAD_LINK)).toBeInTheDocument();
  });

  it('shows the runner checking in', () => {
    const { rerender } = renderWithQuery(<ConnectStep node={pending()} mode="connect" />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Waiting for the runner to check in…',
    );
    rerender(<ConnectStep node={pending({ connection: connection() })} mode="connect" />);
    expect(screen.getByRole('status')).toHaveTextContent('Connected');
  });

  it('Cancel setup in pending-connect retires the node after confirming', async () => {
    const { writes } = mockApi({ [RETIRE]: {} });
    renderWithQuery(<ConnectStep node={pending()} mode="connect" />);
    click('Cancel setup');
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm' }),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith('/nodes'));
    expect(writes()).toEqual([RETIRE]);
  });

  it('never mentions an external ID', () => {
    withLink(pending(), { awsQuickCreateURL: QUICK });
    expect(screen.queryByText(/external id/i)).toBeNull();
    expect(screen.getByText(/capped by a permission boundary/)).toBeInTheDocument();
  });
});

describe('update', () => {
  const outdated = (over: Partial<Node> = {}) =>
    byoNode({ state: 'needs-connection-update', ...over });
  const outdatedGcp = (allowDestroy: boolean | null = null) =>
    gcpNode({
      state: 'needs-connection-update',
      connection: connection({ allowDestroy }),
    });
  const GCP_ANSWER = {
    connect: { gcpCloudShellCommand: 'B', gcpCloudShellURL: shell('runner-v3') },
  };

  it('shows Update your connection, naming what waits for it', async () => {
    mockApi({ [CONNECT]: { connect: { awsStackUpdateURL: UPDATE } } });
    const availableRelease = { seq: 13, name: '2026.12.30', createdAt: '' };
    const { rerender } = renderWithQuery(
      <ConnectStep node={outdated({ availableRelease })} mode="update" />,
    );
    expect(screen.getByText('Update your connection')).toBeInTheDocument();
    expect(screen.getByText(/^Release 2026\.12\.30 needs a newer/)).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Open AWS console' })).toHaveAttribute(
      'href',
      UPDATE,
    );
    rerender(<ConnectStep node={outdated()} mode="update" />);
    expect(screen.getByText(/^The next job needs a newer/)).toBeInTheDocument();
    const stateMessage = 'update your connection: DIMO changed its job-signing key';
    rerender(<ConnectStep node={outdated({ stateMessage })} mode="update" />);
    expect(screen.getByText(/changed the key that signs its jobs/)).toBeInTheDocument();
  });

  it.each([
    ['K1,K2', UPDATE, 'K1,K2'],
    [undefined, UPDATE, 'K3'],
    [undefined, `${HOME}#/stacks/update/template?stackId=x`, null],
  ])(
    'shows the JobSigningPublicKey to paste beside the stack-update link: %s',
    async (jobSigningPublicKey, awsStackUpdateURL, shown) => {
      mockApi({ [CONNECT]: { connect: { awsStackUpdateURL, jobSigningPublicKey } } });
      renderWithQuery(<ConnectStep node={outdated()} mode="update" />);
      await screen.findByRole('link', { name: 'Open AWS console' });
      if (shown) expect(command()).toBe(shown);
      else expect(document.querySelector('.copyable-row')).toBeNull();
    },
  );

  it.each([
    [true, 'B -allow-destroy'],
    [null, 'B'],
  ])(
    "defaults the GCP consent to the runner's reported allowDestroy: %s",
    async (allowDestroy, expected) => {
      mockApi({ [CONNECT]: GCP_ANSWER });
      renderWithQuery(<ConnectStep node={outdatedGcp(allowDestroy)} mode="update" />);
      await screen.findByRole('link', { name: 'Open in Cloud Shell' });
      expect(command()).toBe(expected);
    },
  );

  const chooseBoth = () => {
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Allow DIMO to delete this node' }),
    );
    fireEvent.change(screen.getByLabelText('Let DIMO support look at the node until'), {
      target: { value: '2026-12-31' },
    });
  };
  const BOTH = 'B -allow-destroy -support-until 2026-12-31T23:59:59Z';

  it('the needs-connection-update GCP command goes through gcpConsentCommand', async () => {
    mockApi({ [CONNECT]: GCP_ANSWER });
    renderWithQuery(<ConnectStep node={outdatedGcp()} mode="update" />);
    await screen.findByRole('link', { name: 'Open in Cloud Shell' });
    expect(command()).toBe('B');
    expect(
      screen.getByText(/delete not allowed; DIMO support access off/),
    ).toBeInTheDocument();
    chooseBoth();
    expect(command()).toBe(BOTH);
    expect(
      screen.getByText(/delete allowed; DIMO support access until Dec 31, 2026/),
    ).toBeInTheDocument();
  });

  it('the reconnect GCP command keeps the chosen consents', async () => {
    mockApi({ [CONNECT]: GCP_ANSWER });
    renderWithQuery(
      <ConnectStep node={{ ...outdatedGcp(), state: 'disconnected' }} mode="reconnect" />,
    );
    click('Get a new connection link');
    await screen.findByRole('link', { name: 'Open in Cloud Shell' });
    chooseBoth();
    expect(command()).toBe(BOTH);
  });
});

describe('reconnect', () => {
  const gone = (over: Partial<Node> = {}) =>
    byoNode({
      state: 'disconnected',
      connection: connection({ state: 'disconnected' }),
      ...over,
    });

  it('asks for a new link only on click, then offers both ways on AWS', async () => {
    const { writes } = mockApi({
      [CONNECT]: { connect: { awsQuickCreateURL: QUICK, awsStackUpdateURL: UPDATE } },
    });
    const view = renderWithQuery(<div />);
    // The setup's link, used up long ago.
    view.client.setQueryData(nodeKeys.connect('acme-fleet'), {
      connect: { awsQuickCreateURL: `${QUICK}-old` },
    });
    view.rerender(<ConnectStep node={gone()} mode="reconnect" />);
    expect(writes()).toEqual([]);
    expect(screen.queryByRole('link')).toBeNull();
    click('Get a new connection link');
    expect(await screen.findByRole('link', { name: 'Open AWS console' })).toHaveAttribute(
      'href',
      QUICK,
    );
    expect(link('Update the stack')).toHaveAttribute('href', UPDATE);
    expect(command()).toBe('K3');
    expect(writes()).toEqual([CONNECT]);
  });

  it('shows only the links that are safe', async () => {
    mockApi({
      [CONNECT]: {
        connect: { awsQuickCreateURL: 'https://evil.io/', awsStackUpdateURL: UPDATE },
      },
    });
    renderWithQuery(<ConnectStep node={gone()} mode="reconnect" />);
    click('Get a new connection link');
    await screen.findByRole('link', { name: 'Update the stack' });
    expect(screen.queryByText(/create it again/)).toBeNull();
  });

  it('names the bound account', () => {
    renderWithQuery(<ConnectStep node={gone()} mode="reconnect" />);
    expect(screen.getByText(/Use the same AWS account 441023871190/)).toBeInTheDocument();
  });

  it('on a failed node says to retry afterwards', () => {
    const { rerender } = renderWithQuery(
      <ConnectStep node={gone({ state: 'failed' })} mode="reconnect" />,
    );
    expect(screen.getByText(/use the button below to try again/)).toBeInTheDocument();
    rerender(<ConnectStep node={gone()} mode="reconnect" />);
    expect(screen.queryByText(/use the button below to try again/)).toBeNull();
  });
});
