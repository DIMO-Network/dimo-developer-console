import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import en from '../../../../messages/en/nodes.json';
import { whole } from '@/app/nodes/__fixtures__/nodes';
import { NodeBreadcrumbs } from '@/app/nodes/components/NodeBreadcrumbs';
import {
  HOSTNAME_TONE,
  HostnameChip,
  NodeStatusChip,
  RECORD_TONE,
  RecordStatusChip,
  STATE_TONE,
} from '@/app/nodes/components/NodeStatusChip';
import { lastCheckedAt, RecordsTable } from '@/app/nodes/components/RecordsTable';
import { REGIONS } from '@/app/nodes/components/regions';
import { serviceLabelKey } from '@/app/nodes/components/services';
import { CREATE_STEPS, stepLabelKey, UPGRADE_STEPS } from '@/app/nodes/components/steps';
import type { DnsRecord } from '@/types/node';

const ownership: DnsRecord = {
  purpose: 'ownership',
  type: 'TXT',
  name: '_dimo-verify.nodes.acme.com',
  value: 'dimo-verify=q7Xk2mPz9LwR4tNc',
  status: 'found',
  checkedAt: '2026-12-18T14:02:00Z',
};
const certificate: DnsRecord = {
  purpose: 'certificate',
  type: 'CNAME',
  name: '_acme-challenge.nodes.acme.com',
  value: '_acme-challenge.acme-fleet.node-delegation.net',
  status: 'missing',
  checkedAt: '2026-12-18T14:03:00Z',
};
const table = (props: Partial<React.ComponentProps<typeof RecordsTable>> = {}) =>
  render(
    <RecordsTable
      records={[ownership, certificate]}
      hostname="nodes.acme.com"
      hostnameState="pending"
      checkedAt={null}
      {...props}
    />,
  );

describe('status chips', () => {
  it.each(Object.keys(STATE_TONE))('NodeStatusChip labels %s', (state) => {
    render(<NodeStatusChip state={state} />);
    expect(screen.getByText(en.state[state as keyof typeof en.state])).toBeVisible();
  });
  it.each(Object.keys(HOSTNAME_TONE))('HostnameChip labels %s', (state) => {
    render(<HostnameChip state={state} />);
    expect(
      screen.getByText(en.hostnameState[state as keyof typeof en.hostnameState]),
    ).toBeVisible();
  });
  it.each(Object.keys(RECORD_TONE))('RecordStatusChip labels %s', (state) => {
    render(<RecordStatusChip state={state} />);
    expect(
      screen.getByText(en.recordStatus[state as keyof typeof en.recordStatus]),
    ).toBeVisible();
  });
  it.each([
    ['pending-connect', 'Being set up'],
    ['needs-connection-update', 'Updating'],
    ['running', 'Running'],
  ])("a %s node on DIMO's cloud never waits for its owner", (state, label) => {
    render(<NodeStatusChip state={state} mode="managed" />);
    expect(screen.getByText(label)).toBeVisible();
  });
  it("shows 'Hibernating' for an unknown 'hibernating' state", () => {
    render(<NodeStatusChip state="hibernating" />);
    expect(screen.getByText('Hibernating')).toBeVisible();
  });
});

describe('RecordsTable', () => {
  it('shows the TXT ownership record with its value and Found', () => {
    table();
    // Type, value and status: once in their column, once with the name for phones.
    expect(screen.getAllByText('TXT')).toHaveLength(2);
    expect(screen.getByText(whole(ownership.name))).toBeInTheDocument();
    expect(screen.getAllByText(whole(ownership.value))).toHaveLength(2);
    expect(screen.getByText('Proves you own the domain')).toBeInTheDocument();
    expect(screen.getAllByText('Found')).toHaveLength(2);
  });

  it('shows Not found yet for a missing record', () => {
    table();
    expect(screen.getAllByText('Not found yet')).toHaveLength(2);
  });

  it("shows node-control's note under the status", () => {
    const message = 'proxied by Cloudflare: turn proxying off';
    table({ records: [{ ...ownership, status: 'mismatch', message }] });
    expect(screen.getAllByText('Wrong value')).toHaveLength(2);
    expect(screen.getAllByText(message)).toHaveLength(2);
  });

  it('shows the moved banner when hostnameState is moved', () => {
    table({ hostnameState: 'moved' });
    expect(
      screen.getByText(whole('The records for nodes.acme.com are gone')),
    ).toBeVisible();
  });

  it('has no banner otherwise', () => {
    table({ hostnameState: 'active' });
    expect(screen.queryByText(/are gone/)).toBeNull();
  });

  it('Check now calls onCheckNow', () => {
    const onCheckNow = jest.fn();
    table({ onCheckNow });
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }));
    expect(onCheckNow).toHaveBeenCalledTimes(1);
  });

  it('compact shows purposes and statuses without the values', () => {
    table({ compact: true });
    expect(screen.getByText('Ownership')).toBeInTheDocument();
    expect(screen.getByText('Certificate')).toBeInTheDocument();
    expect(screen.queryByText(whole(ownership.value))).toBeNull();
    expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull();
  });

  it('lastCheckedAt is the newest check', () => {
    expect(lastCheckedAt([certificate, ownership])).toBe(certificate.checkedAt);
    expect(lastCheckedAt([{ ...ownership, checkedAt: null }])).toBeNull();
  });
});

describe('NodeBreadcrumbs', () => {
  it('links back to Nodes and leaves the current page as text', () => {
    render(<NodeBreadcrumbs trail={[{ label: 'northwind' }]} />);
    expect(screen.getByRole('link', { name: 'Nodes' })).toHaveAttribute('href', '/nodes');
    expect(screen.getByText('northwind').tagName).toBe('SPAN');
  });
});

describe('tables', () => {
  it.each(['warp-drive', 'ca-servers', 'auth', 'constructor'])(
    'stepLabelKey returns null for %s',
    (step) => expect(stepLabelKey(step)).toBeNull(),
  );

  it("CREATE_STEPS follows nodectl's phase groups", () => {
    const gcp = [
      'cloud-dependencies',
      'operators',
      'infra',
      'certificates',
      'apps',
      'verify',
      'smoke',
    ];
    expect(CREATE_STEPS.gcp).toEqual(gcp);
    expect(CREATE_STEPS.aws).toEqual(['kube-cluster', ...gcp]);
  });

  it('UPGRADE_STEPS includes crds between refresh and apply', () => {
    expect(UPGRADE_STEPS).toEqual([
      'snapshot',
      'refresh',
      'crds',
      'apply',
      'verify',
      'smoke',
    ]);
  });

  it('REGIONS match the contract', () => {
    expect(REGIONS.aws.map(({ id }) => id)).toEqual([
      'us-east-1',
      'us-east-2',
      'us-west-2',
      'eu-central-1',
      'eu-west-1',
    ]);
    expect(REGIONS.gcp.map(({ id }) => id)).toEqual([
      'us-central1',
      'us-east1',
      'us-east4',
      'europe-west1',
      'europe-west3',
    ]);
  });

  it('serviceLabelKey falls back to null', () => {
    expect(serviceLabelKey('dq')).toBe('services.dq');
    expect(serviceLabelKey('metrics')).toBeNull();
  });
});
