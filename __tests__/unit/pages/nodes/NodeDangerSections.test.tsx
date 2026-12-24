import React from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import en from '../../../../messages/en/nodes.json';
import { NodeDetail } from '@/app/nodes/[id]/components/NodeDetail';
import {
  byoNode,
  connection,
  GCP_BASE,
  gcpNode,
  managedNode,
  mockApi,
  nodeRoutes,
  refusal,
  renderWithQuery,
  run,
  updateStackUrl,
} from '@/app/nodes/__fixtures__/nodes';
import type { Node, RunWithEvents } from '@/types/node';

const originalFetch = global.fetch;
const JOBS = 'POST /api/nodes/acme-fleet/jobs';
const RETIRE = 'POST /api/nodes/acme-fleet/retire';
const UNTIL = '2026-12-31T23:59:59Z';

const show = (node: Node, routes: object = {}, runs: RunWithEvents[] = []) => {
  const api = mockApi({ ...nodeRoutes(node, runs), ...routes });
  return { ...api, ...renderWithQuery(<NodeDetail node={node} />) };
};
const button = (name: string) => screen.queryByRole('button', { name });
// The button in the dialog names what it does.
const confirm = (name = 'Delete node') =>
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
const section = (title: string) =>
  screen.getByRole('heading', { name: title }).closest('section')!;
const command = (title: string) =>
  section(title).querySelector('.copyable-row p')!.textContent;
const refusedDestroy = (code: RunWithEvents['refusal']) =>
  run({ command: 'destroy', state: 'refused', refusal: code });

describe('delete', () => {
  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('explains AllowDestroy before deleting a BYO AWS node', () => {
    show(byoNode());
    const text = section('Delete node').textContent;
    expect(text).toContain(en.delete.allowFirstAws);
    expect(text).toMatch(
      /choose the stack dimo-node-acme-fleet.*Update, then Make a direct update.*Set AllowDestroy to true.*Submit.*choose Delete node/s,
    );
    expect(section('Delete node').id).toBe('delete-node');
  });

  it('shows the -allow-destroy command for a BYO GCP node', () => {
    show(gcpNode());
    expect(command('Delete node')).toBe(GCP_BASE);
    fireEvent.click(screen.getByRole('checkbox', { name: /Allow DIMO to delete/ }));
    expect(command('Delete node')).toBe(`${GCP_BASE} -allow-destroy`);
    expect(section('Delete node')).toHaveTextContent('gcloud auth login');
  });

  it('shows no command that node-control changed, on any section', () => {
    const bootstrapCommand = `${GCP_BASE} -allow-destroy`;
    show(gcpNode({ gcp: { project: 'acme-dimo-node', bootstrapCommand } }));
    fireEvent.click(button('Grant support access')!);
    for (const title of ['Delete node', 'Support access']) {
      expect(section(title)).toHaveTextContent(/can't confirm that this is DIMO's/);
      expect(section(title).querySelector('.copyable-row')).toBeNull();
    }
    // This one the console writes by itself.
    expect(command('Cloud access')).toMatch(/ -remove$/);
  });

  it('never carries a token: only the connect steps have one', () => {
    const bootstrapCommand = `${GCP_BASE} -enrollment-token 't1'`;
    show(gcpNode({ gcp: { project: 'acme-dimo-node', bootstrapCommand } }));
    expect(section('Delete node').querySelector('.copyable-row')).toBeNull();
  });

  it('drops the Google steps too once the project allows it: they would turn it off', () => {
    show(gcpNode({ connection: connection({ allowDestroy: true }) }));
    const text = section('Delete node');
    expect(text).toHaveTextContent(en.delete.allowed);
    expect(text).not.toHaveTextContent(/bootstrap\.sh|Cloud Shell/);
    expect(within(text).queryByRole('checkbox')).toBeNull();
  });

  it('says what comes after the Google steps', () => {
    show(gcpNode());
    expect(section('Delete node')).toHaveTextContent(
      /Wait a minute, then come back here and choose Delete node\./,
    );
  });

  it('a support command turns the delete consent off, unless the owner ticks it there', () => {
    show(gcpNode({ connection: connection({ allowDestroy: true }) }));
    fireEvent.click(button('End support access')!);
    // node-control's word that it is on ticks nothing.
    expect(command('Support access')).toBe(GCP_BASE);
    expect(section('Support access')).toHaveTextContent(/This command turns that off/);
    fireEvent.click(
      within(section('Support access')).getByRole('checkbox', {
        name: 'Allow DIMO to delete this node',
      }),
    );
    expect(command('Support access')).toBe(`${GCP_BASE} -allow-destroy`);
  });

  it('drops the steps once the account allows the delete', () => {
    show(byoNode({ connection: connection({ allowDestroy: true }) }));
    expect(section('Delete node')).toHaveTextContent(en.delete.allowed);
    expect(section('Delete node')).not.toHaveTextContent('AllowDestroy');
  });

  it('the page-level Delete node button is destructive-ghost', () => {
    show(byoNode());
    expect(button('Delete node')).toHaveClass('destructive-ghost');
  });

  it('deleting a connected BYO node queues a destroy job after confirming', async () => {
    const { sent, writes } = show(byoNode(), { [JOBS]: {} });
    fireEvent.click(button('Delete node')!);
    expect(screen.getByRole('dialog')).toHaveTextContent('Delete acme-fleet?');
    expect(screen.getByRole('dialog')).toHaveTextContent(en.delete.byoAws);
    expect(writes()).toEqual([]);
    confirm();
    await waitFor(() => expect(sent(JOBS)).toEqual([{ command: 'destroy' }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it.each(['stale', 'disconnected', 'not-connected'] as const)(
    'offers no BYO Delete while the runner is %s',
    (state) => {
      show(byoNode({ connection: connection({ state }) }));
      expect(button('Delete node')).toBeNull();
      expect(section('Delete node')).toHaveTextContent('Reconnect your runner first.');
    },
  );

  it('offers no BYO Delete while the runner is paused', () => {
    show(byoNode({ connection: connection({ paused: true }) }));
    expect(button('Delete node')).toBeNull();
    expect(section('Delete node')).toHaveTextContent('Resume your runner first.');
  });

  it.each([
    ['runner paused by the account owner', en.errors.runnerPaused],
    ['node not connected', en.errors.reconnectFirst],
    ['a job is running', en.errors.busy],
  ])('a destroy refused with "%s" says so in the modal', async (message, copy) => {
    show(byoNode(), { [JOBS]: refusal(409, 'wrong-state', { message }) });
    fireEvent.click(button('Delete node')!);
    confirm();
    expect(
      await within(screen.getByRole('dialog')).findByRole('alert'),
    ).toHaveTextContent(copy);
  });

  // The runner doesn't trust DIMO's new signing key, so it would never take the
  // delete. The words are node-control's (internal/lifecycle, MsgKeyRotation).
  describe('a destroy refused because the runner has to be updated', () => {
    const NEW_KEY = 'update your connection: DIMO changed its job-signing key';
    const CONNECT = 'POST /api/nodes/acme-fleet/connect';
    const refuse = async (over: Partial<Node>) => {
      const node = byoNode(over);
      const api = show(node, {
        [JOBS]: refusal(409, 'wrong-state', { message: NEW_KEY }),
        [CONNECT]: { connect: { awsStackUpdateURL: updateStackUrl(node) } },
      });
      fireEvent.click(button('Delete node')!);
      confirm();
      expect(await screen.findByText(en.errors.updateFirst)).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.queryByText(en.errors.busy)).toBeNull();
      return api;
    };
    const step = () => screen.getByRole('heading', { name: 'Update your connection' });
    const leads = () => {
      const link = within(section('Delete node')).getByRole('link', {
        name: 'Show the steps',
      });
      expect(link).toHaveAttribute('href', '#update-connection');
      expect(document.getElementById('update-connection')).toContainElement(step());
    };

    it('leads to the step that is there already', async () => {
      await refuse({ state: 'needs-connection-update', stateMessage: NEW_KEY });
      leads();
      expect(screen.getAllByText('Update your connection')).toHaveLength(1);
    });

    // node-control moves a failed node to no other state for it.
    it('shows the step on a failed node, for the new key, and only then', async () => {
      const { writes } = await refuse({ state: 'failed' });
      leads();
      expect(screen.getByText(en.connect.update.keyAws)).toBeInTheDocument();
      expect(
        await screen.findByRole('link', { name: 'Open AWS console' }),
      ).toHaveAttribute('href', expect.stringContaining('/stacks/update/template'));
      expect(writes()).toEqual([JOBS, CONNECT]);
    });

    // There it follows the runner's next poll, and asking for a link is refused.
    it('says on a running node that the step is about to show', async () => {
      const { writes } = await refuse({ state: 'running' });
      expect(section('Delete node')).toHaveTextContent(en.delete.updateSoon);
      expect(screen.queryByRole('link', { name: 'Show the steps' })).toBeNull();
      expect(screen.queryByText(en.connect.update.title)).toBeNull();
      expect(writes()).toEqual([JOBS]);
    });
  });

  it('a destroy refused for consent shows the AllowDestroy instructions', async () => {
    const node = byoNode();
    const { rerender } = show(node, {
      [JOBS]: refusal(409, 'wrong-state', {
        message: 'delete is not allowed in your account',
      }),
    });
    fireEvent.click(button('Delete node')!);
    confirm();
    expect(
      await screen.findByText('Your account refused the delete'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(section('Delete node')).toHaveTextContent(/Set AllowDestroy to true/);
    // Until the node next changes state.
    rerender(<NodeDetail node={{ ...node, state: 'disconnected' }} />);
    expect(screen.queryByText('Your account refused the delete')).toBeNull();
  });

  describe('once the owner has allowed the delete that was refused', () => {
    const allowing = connection({ allowDestroy: true });
    const isAllowed = () => {
      const text = section('Delete node');
      expect(text).toHaveTextContent(en.delete.allowed);
      expect(text).not.toHaveTextContent(/AllowDestroy|bootstrap\.sh/);
      expect(screen.queryByText(en.delete.refusedTitle)).toBeNull();
    };

    it.each([
      ['AWS', byoNode],
      ['Google Cloud', gcpNode],
    ])('says so, and drops the steps: %s', async (_name, make) => {
      const node = make({ connection: connection({ allowDestroy: false }) });
      const { rerender } = show(node, {
        [JOBS]: refusal(409, 'wrong-state', {
          message: 'delete is not allowed in your account',
        }),
      });
      fireEvent.click(button('Delete node')!);
      confirm();
      expect(await screen.findByText(en.delete.refusedTitle)).toBeInTheDocument();
      rerender(<NodeDetail node={{ ...node, connection: allowing }} />);
      isAllowed();
    });

    it('says so after a run that was refused too', async () => {
      const node = byoNode();
      const { rerender } = show(node, {}, [refusedDestroy('destroy-not-allowed')]);
      expect(await screen.findByText(en.delete.refusedTitle)).toBeInTheDocument();
      rerender(<NodeDetail node={{ ...node, connection: allowing }} />);
      isAllowed();
    });
  });

  it.each([
    ['destroy-not-allowed', en.delete.refusedBody],
    ['bad-image', en.refusal.badImage],
  ] as const)(
    'shows the refusal banner when the last destroy was refused: %s',
    async (code, copy) => {
      show(byoNode(), {}, [refusedDestroy(code)]);
      expect(
        await screen.findByText('Your account refused the delete'),
      ).toBeInTheDocument();
      expect(screen.getByText(copy)).toBeInTheDocument();
    },
  );

  it('deleting a managed node retires it after confirming', async () => {
    const { writes } = show(managedNode(), { 'POST /api/nodes/demo-lab/retire': {} });
    fireEvent.click(button('Delete node')!);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(/30 days.*export what you need through them/);
    expect(dialog).toHaveTextContent(/closes the AWS account/);
    confirm();
    await waitFor(() => expect(writes()).toEqual(['POST /api/nodes/demo-lab/retire']));
  });

  it('a managed node in its export window shows the export notice and no Delete button', () => {
    show(managedNode({ exportUntil: '2099-01-21T12:00:00Z' }));
    expect(section('Delete node')).toHaveTextContent(/until January 21, 2099/);
    expect(button('Delete node')).toBeNull();
  });
});

describe('support access', () => {
  const pickDate = () =>
    fireEvent.change(screen.getByLabelText('Allow access until the end of (UTC)'), {
      target: { value: '2026-12-31' },
    });

  it('builds the support-access value from the chosen date', () => {
    const { unmount } = show(byoNode());
    pickDate();
    expect(command('Support access')).toBe(UNTIL);
    expect(section('Support access')).toHaveTextContent(
      /choose the stack dimo-node-acme-fleet.*Paste this value into SupportAccessUntil/s,
    );
    unmount();
    show(gcpNode());
    pickDate();
    fireEvent.click(button('Grant support access')!);
    expect(command('Support access')).toBe(`${GCP_BASE} -support-until ${UNTIL}`);
  });

  it('defaults to three days from now', () => {
    show(byoNode());
    const inThreeDays = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    expect(command('Support access')).toBe(`${inThreeDays}T23:59:59Z`);
  });

  it('GCP commands keep both consents', () => {
    show(gcpNode());
    const allow = screen.getByRole('checkbox', { name: /Allow DIMO to delete/ });
    fireEvent.click(allow);
    pickDate();
    fireEvent.click(button('Grant support access')!);
    const both = `${GCP_BASE} -allow-destroy -support-until ${UNTIL}`;
    for (const title of ['Support access', 'Delete node']) {
      expect(command(title)).toBe(both);
      expect(section(title)).toHaveTextContent(
        /delete allowed; DIMO support access until Dec 31, 2026/,
      );
    }
    fireEvent.click(allow);
    for (const title of ['Support access', 'Delete node']) {
      expect(command(title)).toBe(`${GCP_BASE} -support-until ${UNTIL}`);
    }
    // Ending it takes a run of the script too.
    fireEvent.click(button('End support access')!);
    expect(command('Support access')).toBe(GCP_BASE);
  });

  it("GCP Open in Cloud Shell opens the node's runner tag", () => {
    show(gcpNode({ templateVersion: 2 }));
    for (const link of screen.getAllByRole('link', { name: 'Open in Cloud Shell' })) {
      const href = link.getAttribute('href');
      expect(href).toContain('cloudshell_git_branch=runner-v2');
      expect(href).toContain(
        'cloudshell_git_repo=https%3A%2F%2Fgithub.com%2FDIMO-Network%2Fdimo-node-runner&',
      );
    }
  });

  it('support copy never mentions tokens', () => {
    show(gcpNode());
    expect(section('Support access').textContent).not.toMatch(/token/i);
    expect(section('Support access')).toHaveTextContent(en.support.gcpScope);
    expect(JSON.stringify(en.support)).not.toMatch(/token/i);
  });
});

describe('cloud access', () => {
  it('offers Remove from DIMO on a running BYO node and warns before confirming', async () => {
    const { writes } = show(byoNode(), { [RETIRE]: {} });
    fireEvent.click(button('Remove from DIMO')!);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Your node stops working: its addresses under');
    expect(dialog).toHaveTextContent('AWS keeps charging you for them');
    expect(writes()).toEqual([]);
    confirm('Remove from DIMO');
    await waitFor(() => expect(push).toHaveBeenCalledWith('/nodes'));
    expect(writes()).toEqual([RETIRE]);
  });

  it.each(['disconnected', 'failed'] as const)(
    'offers Remove from DIMO on a %s BYO node',
    (state) => {
      show(byoNode({ state }));
      expect(button('Remove from DIMO')).toBeEnabled();
    },
  );

  it('Remove answered 409 shows the remove copy', async () => {
    show(byoNode(), { [RETIRE]: refusal(409, 'wrong-state') });
    fireEvent.click(button('Remove from DIMO')!);
    confirm('Remove from DIMO');
    expect(await screen.findByRole('alert')).toHaveTextContent(en.errors.cantRemove);
  });

  it.each([
    ['connected', 'Connected'],
    ['stale', /^Last seen /],
    ['disconnected', 'Disconnected'],
  ] as const)('says how the runner is: %s', (state, label) => {
    show(byoNode({ connection: connection({ state }) }));
    expect(within(section('Cloud access')).getByText(label)).toBeInTheDocument();
  });

  it('shows how to remove the runner on Google Cloud', () => {
    show(gcpNode());
    expect(command('Cloud access')).toBe(
      'deploy/gcp/bootstrap.sh -project acme-dimo-node -region us-central1 -remove',
    );
  });

  it('managed nodes show no support, disconnect, remove or AllowDestroy copy', () => {
    const { container } = show(managedNode());
    expect(section('Support access')).toHaveTextContent(en.support.managed);
    expect(button('Remove from DIMO')).toBeNull();
    expect(container.textContent).not.toMatch(
      /AllowDestroy|SupportAccessUntil|Cloud access|runner|CloudFormation/i,
    );
  });
});
