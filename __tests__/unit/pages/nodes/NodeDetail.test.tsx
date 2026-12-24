import React from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';

const flags = { NODES_CONNECT_PAGE_ENABLED: false };
jest.mock('@/utils/featureFlags', () => ({
  NODES_ENABLED: true,
  NODES_ZONE: 'dimonodes.net',
  get NODES_CONNECT_PAGE_ENABLED() {
    return flags.NODES_CONNECT_PAGE_ENABLED;
  },
}));
const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
import { toast } from 'sonner';

import en from '../../../../messages/en/nodes.json';
import { NodeDetail } from '@/app/nodes/[id]/components/NodeDetail';
import { NodeView } from '@/app/nodes/[id]/components/NodeView';
import {
  DELETE_THE_NODE_URL,
  DELETE_WHAT_IS_LEFT_URL,
  USE_YOUR_NODE_URL,
} from '@/app/nodes/components/docs';
import {
  byoNode,
  connection,
  gcpNode,
  managedNode,
  mockApi,
  NO_PRICE,
  nodeRoutes,
  records,
  refusal,
  renderWithQuery,
  run,
  whole,
} from '@/app/nodes/__fixtures__/nodes';
import { useReconnect } from '@/hooks/useNodeActions';
import { useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import type { Node, RunWithEvents } from '@/types/node';

const originalFetch = global.fetch;
const NEWER = { seq: 13, name: '2026.12.30', createdAt: '2026-12-30T00:00:00Z' };
const JOBS = 'POST /api/nodes/acme-fleet/jobs';
const PATCH = 'PATCH /api/nodes/acme-fleet';
const CONNECT = 'POST /api/nodes/acme-fleet/connect';

const show = (
  node: Node,
  {
    runs = [],
    routes = {},
    allowed = true,
  }: {
    runs?: RunWithEvents[];
    routes?: object;
    allowed?: boolean;
  } = {},
) => {
  const api = mockApi({
    'GET /api/me/nodes': { allowed, hasNodes: true },
    ...nodeRoutes(node, runs),
    ...routes,
  });
  return { ...api, ...renderWithQuery(<NodeDetail node={node} />) };
};
const button = (name: string | RegExp) => screen.queryByRole('button', { name });
const change = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('node page', () => {
  beforeEach(() => {
    flags.NODES_CONNECT_PAGE_ENABLED = false;
  });
  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('shows release, region and the account it runs in', () => {
    const { unmount } = show(byoNode());
    expect(screen.getByText('2026.12.18')).toBeInTheDocument();
    expect(screen.getByText('us-east-2')).toBeInTheDocument();
    expect(screen.getByText('Your AWS account 441023871190')).toBeInTheDocument();
    unmount();
    const gcp = show(gcpNode());
    expect(
      screen.getByText('Your Google Cloud project acme-dimo-node'),
    ).toBeInTheDocument();
    gcp.unmount();
    show(managedNode());
    expect(screen.getByText('DIMO cloud')).toBeInTheDocument();
  });

  describe('update', () => {
    it('offers Update node when a newer release exists and queues an upgrade', async () => {
      const { sent } = show(byoNode({ availableRelease: NEWER }), {
        routes: { [JOBS]: {} },
      });
      expect(screen.getByText('Release 2026.12.30 is available.')).toBeInTheDocument();
      expect(button('Apply settings')).toBeNull();
      fireEvent.click(button('Update node')!);
      await waitFor(() => expect(sent(JOBS)).toEqual([{ command: 'upgrade' }]));
    });

    it('hides it without a newer release', () => {
      show(byoNode({ availableRelease: byoNode().release }));
      expect(button('Update node')).toBeNull();
      expect(screen.queryByText(/is available/)).toBeNull();
    });

    it.each([
      ['disconnected', byoNode({ state: 'disconnected' })],
      ['failed', byoNode({ state: 'failed' })],
      ['needs-connection-update', byoNode({ state: 'needs-connection-update' })],
      ['paused', byoNode({ connection: connection({ paused: true }) })],
    ])('says so but offers no button on a %s node', (_name, node) => {
      show({ ...node, availableRelease: NEWER });
      expect(screen.getByText(/Release 2026\.12\.30 is available/)).toBeInTheDocument();
      expect(button('Update node')).toBeNull();
    });

    it('hides Update node during a managed export window', () => {
      show(managedNode({ availableRelease: NEWER, exportUntil: '2099-01-01T00:00:00Z' }));
      expect(button('Update node')).toBeNull();
      expect(screen.queryByText(/is available/)).toBeNull();
    });

    it('Apply settings queues an upgrade at the same release', async () => {
      const { sent } = show(byoNode(), { routes: { [JOBS]: {} } });
      fireEvent.click(button('Apply settings')!);
      await waitFor(() => expect(sent(JOBS)).toEqual([{ command: 'upgrade' }]));
    });

    it.each([
      ['managed', managedNode()],
      ['paused', byoNode({ connection: connection({ paused: true }) })],
      ['failed', byoNode({ state: 'failed' })],
      ['needs-connection-update', byoNode({ state: 'needs-connection-update' })],
    ])('Apply settings is hidden on a %s node', (_name, node) => {
      show(node);
      expect(button('Apply settings')).toBeNull();
    });
  });

  describe('addresses', () => {
    it('lists them with service names and falls back to the raw service id', () => {
      show(
        byoNode({
          hosts: [
            { service: 'dq', url: 'https://dq.nodes.acme.com' },
            { service: 'metrics', url: 'https://metrics.nodes.acme.com' },
          ],
        }),
      );
      expect(screen.getByText('Query API')).toBeInTheDocument();
      expect(screen.getByText('metrics')).toBeInTheDocument();
      expect(screen.getByText(whole('dq.nodes.acme.com')).closest('a')).toHaveAttribute(
        'href',
        'https://dq.nodes.acme.com',
      );
    });

    it('links to nothing but https', () => {
      show(byoNode({ hosts: [{ service: 'dq', url: 'http://dq.nodes.acme.com' }] }));
      const address = screen.getByText(whole('dq.nodes.acme.com'));
      expect(address.closest('a')).toBeNull();
    });

    it('says a new node has no data and links to Use your node', () => {
      show(byoNode());
      expect(screen.getByText(/A new node has no data/)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Use your node' })).toHaveAttribute(
        'href',
        USE_YOUR_NODE_URL,
      );
    });
  });

  describe('connect vehicles', () => {
    const OLD = 'https://login.dimo.org/connect-node#code=old&node=acme-fleet';
    const NEW = 'https://login.dimo.org/connect-node#code=new&node=acme-fleet';
    const REPLACE = 'POST /api/nodes/acme-fleet/connect-code';

    it.each([
      [false, /Use this link with dimocli/, 'See how'],
      [true, /Give this link to the owners/, 'Connecting a fleet? See how'],
    ])(
      'shows the link, who it is for and what it makes public (connect page %s)',
      (enabled, copy, link) => {
        flags.NODES_CONNECT_PAGE_ENABLED = enabled;
        show(byoNode({ connectUrl: OLD }));
        expect(screen.getByText(whole(OLD))).toBeInTheDocument();
        expect(screen.getByText(copy)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: link })).toHaveAttribute(
          'href',
          USE_YOUR_NODE_URL,
        );
        expect(
          screen.getByText(whole(/shows nodes\.acme\.com in DIMO's public directory/)),
        ).toBeInTheDocument();
      },
    );

    it("names a managed node's own domain", () => {
      show(managedNode({ connectUrl: OLD }));
      expect(
        screen.getByText(
          whole(/shows demo-lab\.dimonodes\.net in DIMO's public directory/),
        ),
      ).toBeInTheDocument();
    });

    it('replaces the link after asking', async () => {
      let connectUrl = OLD;
      const api = mockApi({
        'GET /api/nodes/acme-fleet': () => byoNode({ connectUrl }),
        'GET /api/nodes/acme-fleet/runs': [],
        [REPLACE]: () => {
          connectUrl = NEW;
          return byoNode({ connectUrl });
        },
      });
      renderWithQuery(<NodeView id="acme-fleet" />);
      fireEvent.click(await screen.findByRole('button', { name: 'Replace link' }));
      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveTextContent('Replace the link?');
      expect(dialog).toHaveTextContent('Vehicles already connected stay.');
      expect(api.writes()).toEqual([]);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Replace link' }));
      expect(await screen.findByText(whole(NEW))).toBeInTheDocument();
      expect(api.sent(REPLACE)).toEqual([{}]);
    });

    it.each([
      ['without a link', byoNode()],
      ['once retired', byoNode({ connectUrl: OLD, state: 'retired' })],
    ])('has no section %s', (_name, node) => {
      show(node);
      expect(screen.queryByText('Connect vehicles')).toBeNull();
    });
  });

  describe('settings', () => {
    it('saves the channel', async () => {
      const { sent } = show(byoNode(), { routes: { [PATCH]: {} } });
      fireEvent.click(button('Slow')!);
      await waitFor(() => expect(sent(PATCH)).toEqual([{ channel: 'slow' }]));
    });

    describe('once saved', () => {
      // Keeps what it is sent, as node-control does. It answers a read when told to.
      const open = async () => {
        let node = byoNode();
        let held: Promise<void> | undefined;
        const api = mockApi({
          ...nodeRoutes(node),
          'GET /api/me/nodes': { allowed: true, hasNodes: true },
          'GET /api/nodes/acme-fleet': async () => {
            await held;
            return node;
          },
          [PATCH]: (init?: RequestInit) => {
            node = { ...node, ...JSON.parse(init!.body as string) };
            return node;
          },
        });
        const { client } = renderWithQuery(<NodeView id="acme-fleet" />);
        await screen.findByText('Release channel');
        return {
          ...api,
          /** Reads wait until the function it returns is called. */
          holdReads: () => {
            let go = () => {};
            held = new Promise((resolve) => (go = resolve));
            return go;
          },
          /** The setting changes somewhere else, and the page asks again. */
          elsewhere: async (over: Partial<Node>) => {
            node = { ...node, ...over };
            await act(() =>
              client.invalidateQueries({ queryKey: ['node', 'acme-fleet'] }),
            );
          },
        };
      };
      const pressed = (name: string) => button(name)!.getAttribute('aria-pressed');

      it('the channel shows, never the old one in between, and two clicks save once', async () => {
        const { sent, fetchMock, holdReads } = await open();
        const go = holdReads();
        fetchMock.mockClear();
        fireEvent.click(button('Slow')!);
        await waitFor(() => expect(pressed('Slow')).toBe('true'));
        fireEvent.click(button('Slow')!);
        // Saved, and the page has yet to load it.
        await waitFor(() =>
          expect(
            fetchMock.mock.calls.map(([path, init]) => [path, init?.method]),
          ).toEqual([
            ['/api/nodes/acme-fleet', 'PATCH'],
            ['/api/nodes/acme-fleet', undefined],
          ]),
        );
        await act(async () => {});
        expect(pressed('Slow')).toBe('true');
        expect(toast.success).not.toHaveBeenCalled();
        await act(async () => go());
        await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Saved'));
        expect(pressed('Slow')).toBe('true');
        fireEvent.click(button('Slow')!);
        await act(async () => {});
        expect(sent(PATCH)).toEqual([{ channel: 'slow' }]);
      });

      it('the window and the email follow the node again', async () => {
        const { elsewhere } = await open();
        change('Day', '0');
        fireEvent.click(button('Save the maintenance window')!);
        await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
        expect(screen.getByLabelText('Day')).toHaveDisplayValue('Sunday');
        change('Email for node notices', 'ops2@acme.com');
        fireEvent.click(button('Save the email for notices')!);
        await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));
        expect(screen.getByLabelText('Email for node notices')).toHaveValue(
          'ops2@acme.com',
        );
        await elsewhere({ maintenanceWindow: null, notifyEmail: 'ops3@acme.com' });
        await waitFor(() =>
          expect(screen.getByLabelText('Day')).toHaveDisplayValue('Every day'),
        );
        expect(screen.getByLabelText('Email for node notices')).toHaveValue(
          'ops3@acme.com',
        );
      });
    });

    it('shows a read-only chip for the internal channel', () => {
      show(byoNode({ channel: 'internal' }));
      expect(screen.getByText('Internal (DIMO test node)')).toBeInTheDocument();
      expect(button('Slow')).toBeNull();
    });

    it.each([
      ['2', 2],
      ['daily', null],
    ])('saves the maintenance window, day %s', async (day, weekday) => {
      const node = byoNode({
        maintenanceWindow: { weekday: 5, startHourUTC: 1, durationHours: 2 },
      });
      const { sent } = show(node, { routes: { [PATCH]: {} } });
      expect(screen.getByLabelText('Day')).toHaveDisplayValue('Friday');
      expect(button('Save the maintenance window')).toBeDisabled();
      change('Day', day);
      change('Start', '3');
      change('Length', '4');
      fireEvent.click(button('Save the maintenance window')!);
      await waitFor(() =>
        expect(sent(PATCH)).toEqual([
          { maintenanceWindow: { weekday, startHourUTC: 3, durationHours: 4 } },
        ]),
      );
      await waitFor(() => expect(toast.success).toHaveBeenCalled());
    });

    it("shows DIMO's default window when none is set, and a failed save", async () => {
      show(byoNode(), { routes: { [PATCH]: refusal(503, 'unavailable') } });
      expect(screen.getByLabelText('Day')).toHaveDisplayValue('Every day');
      expect(screen.getByLabelText('Start')).toHaveDisplayValue('02:00 UTC');
      expect(screen.getByLabelText('Length')).toHaveDisplayValue('4 hours');
      change('Day', '0');
      fireEvent.click(button('Save the maintenance window')!);
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith("Your change wasn't saved. Try again."),
      );
      expect(screen.getByLabelText('Day')).toHaveDisplayValue('Sunday');
    });

    const EMAIL = 'Email for node notices';
    const save = () => fireEvent.click(button('Save the email for notices')!);

    it('shows the notice email and saves a new one', async () => {
      const { sent } = show(byoNode(), { routes: { [PATCH]: {} } });
      expect(screen.getByLabelText(EMAIL)).toHaveValue('ops@acme.com');
      expect(button('Save the email for notices')).toBeDisabled();
      change(EMAIL, '');
      save();
      expect(await screen.findByText('Enter an email address.')).toBeInTheDocument();
      expect(sent(PATCH)).toEqual([]);
      change(EMAIL, ' ops2@acme.com ');
      save();
      await waitFor(() =>
        expect(sent(PATCH)).toEqual([{ notifyEmail: 'ops2@acme.com' }]),
      );
    });

    it('shows a refused email under the field', async () => {
      show(byoNode(), {
        routes: { [PATCH]: refusal(400, 'invalid', { field: 'notifyEmail' }) },
      });
      change(EMAIL, 'ops2@acme.com');
      save();
      expect(await screen.findByText(/DIMO didn't accept this value/)).toHaveClass(
        'error-message',
      );
    });

    it('a refresh keeps the value being typed', () => {
      const { rerender } = show(byoNode());
      change(EMAIL, 'typing@');
      rerender(<NodeDetail node={byoNode({ notifyEmail: 'someone@else.com' })} />);
      expect(screen.getByLabelText(EMAIL)).toHaveValue('typing@');
    });

    it('is empty once erased', () => {
      show(byoNode({ notifyEmail: undefined }));
      expect(screen.getByLabelText(EMAIL)).toHaveValue('');
    });
  });

  describe('retired', () => {
    const NOTHING = [/^Save/, 'Update node', 'Delete node', 'Remove from DIMO'];

    it('a BYO node shows what is left and nothing to change', async () => {
      show(byoNode({ state: 'retired', availableRelease: NEWER }));
      expect(screen.getByText(/are still in your AWS account/)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Open CloudFormation' })).toHaveAttribute(
        'href',
        expect.stringContaining('filteringText=dimo-node-acme-fleet'),
      );
      expect(DELETE_WHAT_IS_LEFT_URL).toMatch(
        /\/docs\/customer\/revocation\.md#delete-what-is-left$/,
      );
      expect(
        screen.getByRole('link', { name: 'How to delete what is left' }),
      ).toHaveAttribute('href', DELETE_WHAT_IS_LEFT_URL);
      // Also after a delete that went well.
      expect(screen.getByText(/the policy DimoNodeBoundary/)).toBeInTheDocument();
      expect(DELETE_THE_NODE_URL).toMatch(/\/revocation\.md#delete-the-node$/);
      expect(screen.getByRole('link', { name: 'How to do that' })).toHaveAttribute(
        'href',
        DELETE_THE_NODE_URL,
      );
      expect(
        await screen.findByRole('link', { name: 'Deploy a node' }),
      ).toBeInTheDocument();
      for (const name of NOTHING) expect(button(name)).toBeNull();
      expect(screen.queryByText('Addresses')).toBeNull();
    });

    it('a Google Cloud node shows how to remove the runner', () => {
      show(gcpNode({ state: 'retired' }));
      expect(screen.getByText(en.retired.removeRunner)).toBeInTheDocument();
      expect(screen.getByText(whole(/bootstrap\.sh .* -remove$/))).toBeInTheDocument();
    });

    // Its setup was cancelled first, so its version is never known.
    it('a Google Cloud node whose runner never checked in promises no steps', () => {
      show(gcpNode({ state: 'retired', templateVersion: null }));
      expect(screen.getByText(en.retired.leftoversGcp)).toBeInTheDocument();
      expect(screen.queryByText(en.retired.removeRunner)).toBeNull();
      expect(screen.queryByText(en.gcp.noVersion)).toBeNull();
      expect(
        screen.getByRole('link', { name: 'How to delete what is left' }),
      ).toBeInTheDocument();
    });

    it.each([byoNode, gcpNode])('a setup that was cancelled left nothing', (node) => {
      show(
        node({ state: 'retired', connection: connection({ state: 'not-connected' }) }),
      );
      expect(screen.getByText(en.retired.unfinished)).toBeInTheDocument();
      expect(screen.queryByText(/still charges/)).toBeNull();
      expect(screen.queryByRole('link', { name: 'How to do that' })).toBeNull();
      expect(screen.queryByRole('link', { name: 'Open CloudFormation' })).toBeNull();
    });

    it('a managed node says it is gone', () => {
      show(managedNode({ state: 'retired' }), { allowed: false });
      expect(screen.getByText(/closed the AWS account it ran in/)).toBeInTheDocument();
      expect(screen.queryByText(/still charges/)).toBeNull();
      for (const name of NOTHING) expect(button(name)).toBeNull();
      expect(screen.queryByRole('link', { name: 'Deploy a node' })).toBeNull();
    });
  });

  describe('connection', () => {
    it.each([
      ['stale', true],
      ['disconnected', true],
      ['connected', false],
      ['not-connected', false],
    ] as const)(
      'offers reconnect on a failed BYO node only when its runner is gone: %s',
      (state, offered) => {
        const { writes } = show(
          byoNode({ state: 'failed', connection: connection({ state }) }),
        );
        expect(!!screen.queryByText('Reconnect your runner')).toBe(offered);
        expect(writes()).toEqual([]);
      },
    );

    it('a managed disconnected node says nothing is needed', () => {
      show(managedNode({ state: 'disconnected' }));
      expect(
        screen.getByText(/It runs in DIMO's account, so nothing is needed from you/),
      ).toBeInTheDocument();
    });

    it('a managed node needing a connection update shows DIMO is updating its runner', () => {
      const { writes } = show(managedNode({ state: 'needs-connection-update' }));
      expect(
        screen.getByText(
          "DIMO is updating this node's runner. Nothing is needed from you.",
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText('Update your connection')).toBeNull();
      expect(writes()).toEqual([]);
    });

    it.each([
      'pending-connect',
      'needs-connection-update',
      'disconnected',
      'failed',
      'running',
    ] as const)('a managed node gets no connect action while %s', async (state) => {
      const node = managedNode({
        state,
        connection: connection({ state: 'disconnected' }),
      });
      const api = mockApi(nodeRoutes(node));
      const { container } = renderWithQuery(<NodeView id={node.id} />);
      await screen.findByText(/^(Overview|Deploying demo-lab)$/);
      expect(container.textContent).not.toMatch(
        /Get a new (setup|connection) link|Update your connection|Reconnect your runner/,
      );
      expect(api.writes()).toEqual([]);
    });

    it("words node-control's refusal of a forced connect", async () => {
      const Forced = () => {
        const reconnect = useReconnect('demo-lab');
        const errorText = useNodeErrorText();
        return (
          <button onClick={() => reconnect.mutate()}>
            {reconnect.error ? errorText(reconnect.error, 'connect') : 'go'}
          </button>
        );
      };
      mockApi({ 'POST /api/nodes/demo-lab/connect': refusal(409, 'wrong-state') });
      renderWithQuery(<Forced />);
      fireEvent.click(button('go')!);
      expect(
        await screen.findByText("This node doesn't need a new connection right now."),
      ).toBeInTheDocument();
    });
  });

  describe('paused', () => {
    const paused = {
      connection: connection({ paused: true }),
      stateMessage: 'runner paused by the account owner',
    };

    it('shows how to resume on AWS, without repeating the stateMessage', () => {
      show(byoNode(paused));
      expect(screen.getByText('Runner paused by the account owner')).toBeInTheDocument();
      expect(screen.getByText(whole(/^Set RunnerPaused to false/))).toBeInTheDocument();
      expect(
        screen.getAllByRole('link', { name: 'Open CloudFormation' })[0],
      ).toHaveAttribute('href', expect.stringContaining('dimo-node-acme-fleet'));
      expect(screen.queryByText(paused.stateMessage)).toBeNull();
    });

    it('shows the resume command on Google Cloud', () => {
      show(gcpNode(paused));
      expect(
        screen.getByText(
          whole(
            'deploy/gcp/bootstrap.sh -project acme-dimo-node -region us-central1 -resume',
          ),
        ),
      ).toBeInTheDocument();
    });

    it('shows no notice on a managed node', () => {
      show(managedNode({ connection: connection({ paused: true }) }));
      expect(screen.queryByText('Runner paused by the account owner')).toBeNull();
    });
  });

  describe('a delete that stopped part way', () => {
    const stopped = byoNode({
      state: 'failed',
      stateMessage: 'the delete stopped part way; delete it again to finish',
      connection: connection({ allowDestroy: true }),
    });
    const destroy = (message: string) =>
      run({ command: 'destroy', state: 'failed', message });

    it('offers Delete node while another one can finish it', async () => {
      show(stopped, { runs: [destroy('timed out')] });
      expect(await screen.findByText('timed out')).toBeInTheDocument();
      expect(button('Delete node')).toBeEnabled();
    });

    it('offers it nowhere once none can work: only Remove from DIMO', async () => {
      show(stopped, { runs: [destroy('its saved state is gone from the bucket')] });
      expect(await screen.findByText(en.failed.stateGone)).toBeInTheDocument();
      expect(screen.queryByText('Delete node')).toBeNull();
      const removes = screen.getAllByRole('button', { name: en.retire.button });
      expect(removes).toHaveLength(2);
      fireEvent.click(removes[1]);
      expect(await screen.findByRole('dialog')).toHaveTextContent(/delete .* by hand/);
      expect(document.body).not.toHaveTextContent(/use Delete node instead/);
    });
  });

  it('says that the DNS records are gone above everything, once, and what that costs', () => {
    show(byoNode({ hostnameState: 'moved', connectUrl: 'https://login.dimo.org/c' }));
    const title = screen.getByText(
      whole(en.records.moved.title.replace('{hostname}', 'nodes.acme.com')),
    );
    const overview = screen.getByRole('heading', { name: 'Overview' });
    expect(
      title.compareDocumentPosition(overview) & document.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText(en.records.moved.loses)).toHaveTextContent(
      /within hours.*14 days.*a day later/i,
    );
    expect(screen.getByRole('link', { name: 'View records' })).toHaveAttribute(
      'href',
      '#records',
    );
    expect(document.getElementById('records')).not.toBeNull();
  });

  describe('says that the certificate renews by itself', () => {
    const renews = /^The certificate for .* renews by itself/;
    const [ownership, traffic, certificate] = records();

    it('while its record is right', () => {
      show(
        byoNode({ records: [{ ...ownership, status: 'missing' }, traffic, certificate] }),
      );
      expect(screen.getByText(whole(renews))).toBeInTheDocument();
      expect(screen.getByText(en.detail.certificate)).toBeInTheDocument();
      expect(screen.queryByText(en.detail.certificateUntil)).toBeNull();
    });

    it.each([
      [
        'is missing',
        { records: [ownership, traffic, { ...certificate, status: 'missing' }] },
      ],
      [
        'leads elsewhere',
        { records: [ownership, traffic, { ...certificate, status: 'mismatch' }] },
      ],
      ['may no longer be the node’s', { hostnameState: 'moved' }],
    ] as const)('not while the record %s', (_, over) => {
      show(byoNode(over as Partial<Node>));
      expect(document.getElementById('records')).not.toBeNull();
      expect(screen.queryByText(whole(renews))).toBeNull();
      // The day it ends stays, under a label that promises nothing.
      expect(
        screen.getByText(en.detail.certificateUntil).parentElement,
      ).toHaveTextContent('Jan 27, 2027');
      expect(screen.queryByText(en.detail.certificate)).toBeNull();
    });

    it('nor once the node is retired', () => {
      show(byoNode({ state: 'retired' }));
      expect(screen.getByText(en.detail.certificateUntil)).toBeInTheDocument();
    });

    it("always on DIMO's cloud, which has no records of the owner's", () => {
      show(managedNode());
      expect(screen.getByText(en.detail.certificate)).toBeInTheDocument();
    });
  });

  const connectUrl = 'https://login.dimo.org/connect-node#code=c&node=acme-fleet';

  // node-control leaves connectUrl out once it gave the hostname up, and then only a
  // new ownership value counts: anybody could have copied the old one.
  describe('a hostname that is lost', () => {
    const { lost, lostFix, body, loses } = en.records.moved;

    it('asks for the new ownership value and the CNAME itself', () => {
      show(byoNode({ hostnameState: 'moved' }));
      expect(screen.getByText(lost)).toHaveTextContent(/has stopped sending/);
      expect(screen.getByText(lostFix)).toHaveTextContent(
        /ownership record has a new value.*CNAME itself.*DNS only/,
      );
      expect(screen.queryByText(body)).toBeNull();
      expect(screen.queryByText(loses)).toBeNull();
    });

    // No record brings it back then, so it asks for none.
    it('says so once another node has it, and what to do instead', () => {
      const [ownership, ...rest] = records();
      const message =
        'another node has proved this hostname since, and has it now: remove this node, and make a new one with another hostname. If the domain is yours, write to developer-support@dimo.org';
      show(
        byoNode({
          hostnameState: 'moved',
          records: [{ ...ownership, status: 'mismatch', message }, ...rest],
        }),
      );
      const { title, body: why, fix } = en.records.elsewhere;
      const notice = screen
        .getByText(whole(title.replace('{hostname}', 'nodes.acme.com')))
        .closest('h2')!.parentElement!;
      expect(notice).toHaveTextContent(why);
      expect(notice).toHaveTextContent(fix);
      expect(notice).toHaveTextContent(
        en.records.taken.help.replace('{email}', 'developer-support@dimo.org'),
      );
      expect(within(notice).queryByRole('link')).toBeNull();
      expect(screen.getAllByText(en.records.message.elsewhere)).not.toHaveLength(0);
      expect(screen.queryByText(message)).toBeNull();
      expect(document.body).not.toHaveTextContent(/are gone|Still yours\?/);
    });

    it.each([
      ['the node still gets data', { connectUrl }],
      // It never got any, and its value stays.
      ['its first deploy never finished', { hosts: [], release: null }],
    ])('asks for the records as they were while %s', (_, over) => {
      show(byoNode({ hostnameState: 'moved', ...over }));
      expect(screen.getByText(body)).toBeInTheDocument();
      expect(screen.queryByText(lostFix)).toBeNull();
    });
  });

  // Two more checks, an hour apart, and the node gets no more data.
  describe('a traffic record that leads elsewhere, before the hostname is lost', () => {
    const [ownership, traffic, certificate] = records();
    const wrong = (message: string, status: 'mismatch' | 'missing' = 'mismatch') => ({
      ...traffic,
      status,
      message,
    });
    const PROXIED =
      'answers with addresses, not a CNAME: if the record is proxied at Cloudflare, turn proxying off (DNS only)';
    const noTxt = {
      ...ownership,
      status: 'missing' as const,
      message: 'no TXT record',
    };
    const title = whole('*.nodes.acme.com no longer leads to this node');

    it.each([
      ['another name', [ownership, wrong('points at lb.example.com'), certificate]],
      ['nothing', [ownership, wrong('no CNAME record', 'missing'), certificate]],
      ['addresses, with the ownership gone', [noTxt, wrong(PROXIED), certificate]],
    ])('says what is about to happen: %s', (_, wanted) => {
      show(byoNode({ connectUrl, records: wanted }));
      const notice = screen.getByText(title).closest('h2')!.parentElement!;
      expect(notice).toHaveTextContent(en.records.moved.loses);
      expect(notice).toHaveTextContent(en.records.moved.trafficFix);
      expect(within(notice).getByRole('link', { name: 'View records' })).toBeVisible();
    });

    it.each([
      [
        'the lookup failed',
        {
          records: [
            ownership,
            wrong('lookup failed: i/o timeout', 'missing'),
            certificate,
          ],
        },
      ],
      ['it is only proxied', { records: [ownership, wrong(PROXIED), certificate] }],
      [
        'the node never got data',
        {
          connectUrl: undefined,
          hosts: [],
          records: [ownership, wrong('points at lb.example.com'), certificate],
        },
      ],
      [
        'the notice about all records is there',
        {
          hostnameState: 'moved' as const,
          records: [ownership, wrong('points at lb.example.com'), certificate],
        },
      ],
    ])('but not while %s', (_, over) => {
      show(byoNode({ connectUrl, ...over }));
      expect(screen.queryByText(title)).toBeNull();
    });
  });

  describe('a node whose first deploy failed', () => {
    const unfinished: Partial<Node> = {
      state: 'failed',
      release: null,
      hosts: [],
      certificateNotAfter: null,
      lastHeartbeatAt: null,
    };

    it.each([
      ['AWS', byoNode(unfinished)],
      ['Google Cloud', gcpNode(unfinished)],
    ])('says nothing of what is not there yet on %s', (_, node) => {
      show(node);
      expect(screen.getByText(en.detail.noAddresses)).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(
        /from the addresses below|certificate for|Certificate renews|keeps running|It stops working/,
      );
      expect(document.getElementById('records')).not.toBeNull();
      fireEvent.click(button('Remove from DIMO')!);
      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveTextContent(en.retire.warningUnfinished);
      expect(dialog).not.toHaveTextContent('stops working');
    });
  });

  describe('checking the records now', () => {
    const CHECK = 'POST /api/nodes/acme-fleet/records/check';
    const NODE = 'GET /api/nodes/acme-fleet';
    const missing = (checkedAt: string) =>
      byoNode({
        hostnameState: 'moved',
        records: records('acme-fleet', 'nodes.acme.com', 'missing').map((record) => ({
          ...record,
          checkedAt,
        })),
      });
    const check = () => screen.queryByRole('button', { name: 'Check now' });

    it('shows what came of it within seconds, and then stops asking', async () => {
      jest.useFakeTimers();
      try {
        let served = missing('2026-12-24T10:00:00Z');
        const { fetchMock, sent } = mockApi({
          ...nodeRoutes(served),
          [NODE]: () => served,
          [CHECK]: {},
        });
        renderWithQuery(<NodeView id="acme-fleet" />);
        await act(() => jest.advanceTimersByTimeAsync(50));
        fireEvent.click(check()!);
        await act(() => jest.advanceTimersByTimeAsync(50));
        expect(sent(CHECK)).toEqual([{}]);
        // node-control says yes first, and looks afterwards.
        served = byoNode({ hostnameState: 'active', connectUrl });
        await act(() => jest.advanceTimersByTimeAsync(5_100));
        expect(screen.queryByText(/are gone/)).toBeNull();
        // All found: nothing to check.
        expect(check()).toBeNull();
        fetchMock.mockClear();
        await act(() => jest.advanceTimersByTimeAsync(20_000));
        expect(fetchMock).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('gives up asking after a minute, and says to wait after a 429', async () => {
      jest.useFakeTimers();
      try {
        const node = missing('2026-12-24T10:00:00Z');
        let answer: unknown = {};
        const { fetchMock } = mockApi({ ...nodeRoutes(node), [CHECK]: () => answer });
        renderWithQuery(<NodeView id="acme-fleet" />);
        await act(() => jest.advanceTimersByTimeAsync(50));
        fireEvent.click(check()!);
        await act(() => jest.advanceTimersByTimeAsync(61_000));
        fetchMock.mockClear();
        await act(() => jest.advanceTimersByTimeAsync(30_000));
        expect(fetchMock.mock.calls.filter(([path]) => path === NODE.slice(4))).toEqual(
          [],
        );
        answer = refusal(429, 'rate-limited');
        fireEvent.click(check()!);
        await act(() => jest.advanceTimersByTimeAsync(50));
        expect(screen.getByRole('alert')).toHaveTextContent('Try again in a minute.');
        expect(check()).toBeDisabled();
      } finally {
        jest.useRealTimers();
      }
    });
  });

  it('shows nothing about drift', async () => {
    const { container, fetchMock } = show(byoNode(), {
      runs: [
        run({ command: 'drift', state: 'failed', queuedAt: '2026-12-20T00:00:00Z' }),
        run({ command: 'preview', state: 'succeeded', message: '4 changes' }),
      ],
    });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/nodes/acme-fleet/runs',
        expect.anything(),
      ),
    );
    await act(async () => undefined);
    expect(container.textContent).not.toMatch(/drift|preview/i);
    expect(screen.queryByText(/failed/i)).toBeNull();
  });

  it('keeps showing the node and a stale note when a refresh fails', async () => {
    jest.useFakeTimers();
    try {
      let failing = false;
      mockApi({
        ...nodeRoutes(byoNode()),
        'GET /api/nodes/acme-fleet': () =>
          failing ? refusal(502, 'unreachable') : byoNode(),
      });
      renderWithQuery(<NodeView id="acme-fleet" />);
      await act(() => jest.advanceTimersByTimeAsync(10));
      failing = true;
      await act(() => jest.advanceTimersByTimeAsync(60_010));
      expect(screen.getByText(/Couldn't refresh, showing data from/)).toBeInTheDocument();
      expect(screen.getByText('Overview')).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it('shows the export notice on a running managed node in its window only', () => {
    const { unmount } = show(managedNode({ exportUntil: '2099-01-21T12:00:00Z' }));
    // At the top, and in place of the Delete button.
    expect(screen.getAllByText(/until January 21, 2099; export/)).toHaveLength(2);
    unmount();
    show(managedNode());
    expect(screen.queryByText(/keeps serving its APIs until/)).toBeNull();
  });

  it('shows the stateMessage under the status', () => {
    const stateMessage = 'something node-control says from tomorrow on';
    show(byoNode({ stateMessage }));
    expect(screen.getByText(stateMessage)).toBeInTheDocument();
  });

  it.each([
    [
      'running',
      'waiting for AWS capacity; this retries by itself',
      en.stateMessage.capacity,
    ],
    // The panel above says it.
    [
      'needs-connection-update',
      'update your connection: this job needs runner template v2',
      null,
    ],
  ] as const)(
    "says node-control's fixed messages in the owner's words: %s",
    (state, stateMessage, copy) => {
      show(byoNode({ state, stateMessage }));
      if (copy) expect(screen.getByText(copy)).toBeInTheDocument();
      expect(screen.queryByText(stateMessage)).toBeNull();
    },
  );

  it('a de-listed owner sees the full node page', () => {
    show(byoNode({ availableRelease: NEWER, connectUrl: 'https://x' }), {
      allowed: false,
    });
    for (const title of [
      'Overview',
      'Addresses',
      'Connect vehicles',
      'Updates',
      'Notices',
    ]) {
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    }
    expect(screen.getByText(whole('DNS records for nodes.acme.com'))).toBeVisible();
    expect(button('Update node')).toBeEnabled();
  });

  it('never shows a price', () => {
    for (const node of [byoNode(), gcpNode(), managedNode()]) {
      const { container, unmount } = show(node);
      expect(container.textContent).not.toMatch(NO_PRICE);
      unmount();
    }
  });

  it('asks for an update link on view, for a BYO node only', async () => {
    const { sent } = show(byoNode({ state: 'needs-connection-update' }), {
      routes: { [CONNECT]: { connect: {} } },
    });
    await waitFor(() => expect(sent(CONNECT)).toHaveLength(1));
  });
});
