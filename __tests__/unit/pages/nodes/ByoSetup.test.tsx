import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
jest.mock('@/hooks/useGlobalAccount', () => ({
  useGlobalAccount: () => ({
    currentUser: { email: 'owner@example.com' },
    validateCurrentSession: async () => null,
  }),
}));

import en from '../../../../messages/en/nodes.json';
import { ByoSetup } from '@/app/nodes/new/byo/components/ByoSetup';
import { BEFORE_YOU_START_URL } from '@/app/nodes/components/docs';
import {
  mockApi,
  NO_PRICE,
  refusal,
  renderWithQuery,
  whole,
} from '@/app/nodes/__fixtures__/nodes';

const CREATE = 'POST /api/nodes';
const CREATED = { nodeId: 'acme-fleet', records: [], connect: {} };
const originalFetch = global.fetch;
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const chooseGoogle = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Google Cloud' }));
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }));
const fill = () => {
  type('Node name', 'acme-fleet');
  type('Hostname', 'Nodes.Acme.com.');
};

const ACCOUNT = 'AWS account ID (optional)';

describe('BYO setup', () => {
  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('asks for a project on Google Cloud and an optional account id on AWS', () => {
    renderWithQuery(<ByoSetup />);
    expect(screen.getByLabelText(ACCOUNT)).toBeInTheDocument();
    expect(
      screen.getByText(/Enter it if someone else does the AWS part for you\.$/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Project ID')).toBeNull();
    expect(screen.getByLabelText('Region')).toHaveValue('us-east-2');
    chooseGoogle();
    expect(screen.getByLabelText('Project ID')).toBeInTheDocument();
    expect(screen.queryByLabelText(ACCOUNT)).toBeNull();
    expect(screen.getByLabelText('Region')).toHaveValue('us-central1');
  });

  it('says what the node needs before asking for anything', () => {
    const { container } = renderWithQuery(<ByoSetup />);
    expect(container.textContent).toMatch(
      /Use a separate AWS account.*at least 32 vCPUs.*CodeBuild.*about 40 minutes/,
    );
    expect(screen.getByRole('link', { name: 'Before you start' })).toHaveAttribute(
      'href',
      BEFORE_YOU_START_URL,
    );
    expect(container.textContent).not.toMatch(NO_PRICE);
    chooseGoogle();
    expect(container.textContent).toMatch(
      /Use a separate project.*starts with 3 servers of the type e2-highmem-2, and uses 3 to 10 in all.*about 40 minutes/,
    );
    expect(container.textContent).not.toMatch(/AWS account|vCPUs|CodeBuild/);
    expect(container.textContent).not.toMatch(NO_PRICE);
  });

  it("asks for no admin: that is for AWS's page", () => {
    const { container } = renderWithQuery(<ByoSetup />);
    expect(container.textContent).not.toMatch(/ARN|admin/i);
  });

  it('shows where services will answer as the hostname is typed', () => {
    renderWithQuery(<ByoSetup />);
    type('Hostname', 'nodes.acme.com');
    expect(
      screen.getByText(
        whole(/Services answer at dq\.nodes\.acme\.com, din\.nodes\.acme\.com/),
      ),
    ).toBeInTheDocument();
  });

  it.each([
    ['Hostname', 'acme.com', /Use a subdomain, such as/],
    [ACCOUNT, '1234', 'An AWS account ID is 12 digits, without dashes or spaces.'],
  ])('rejects a bad %s', async (label, value, message) => {
    const { writes } = mockApi({});
    renderWithQuery(<ByoSetup />);
    fill();
    type(label, value);
    next();
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it('posts byo gcp with the project, hostname and email, and opens the node', async () => {
    const { sent } = mockApi({ [CREATE]: CREATED });
    renderWithQuery(<ByoSetup />);
    fill();
    // Left behind on the other cloud: neither sent nor in the way.
    type(ACCOUNT, '12');
    chooseGoogle();
    type('Project ID', 'acme-dimo-node');
    next();
    await waitFor(() => expect(push).toHaveBeenCalledWith('/nodes/acme-fleet'));
    expect(sent(CREATE)).toEqual([
      {
        nodeId: 'acme-fleet',
        mode: 'byo',
        cloud: 'gcp',
        region: 'us-central1',
        hostname: 'nodes.acme.com',
        notifyEmail: 'owner@example.com',
        gcpProject: 'acme-dimo-node',
      },
    ]);
  });

  it.each([
    [{}, {}],
    [{ [ACCOUNT]: '441023871190' }, { awsAccountId: '441023871190' }],
  ])('posts byo aws with %j set', async (typed, extra) => {
    const { sent } = mockApi({ [CREATE]: CREATED });
    renderWithQuery(<ByoSetup />);
    fill();
    Object.entries(typed).forEach(([label, value]) => type(label, value as string));
    next();
    await waitFor(() => expect(sent(CREATE)).toHaveLength(1));
    expect(sent(CREATE)[0]).toEqual({
      nodeId: 'acme-fleet',
      mode: 'byo',
      cloud: 'aws',
      region: 'us-east-2',
      hostname: 'nodes.acme.com',
      notifyEmail: 'owner@example.com',
      ...extra,
    });
  });

  it('defaults the notice email to the account email', () => {
    renderWithQuery(<ByoSetup />);
    expect(screen.getByLabelText('Email for node notices')).toHaveValue(
      'owner@example.com',
    );
  });

  it('shows the limit-reached copy as a form line', async () => {
    mockApi({ [CREATE]: refusal(409, 'limit-reached') });
    renderWithQuery(<ByoSetup />);
    fill();
    next();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "You've reached the node limit for your account.",
    );
  });

  it('takes the hostname out of a pasted address', async () => {
    const { sent } = mockApi({ [CREATE]: CREATED });
    renderWithQuery(<ByoSetup />);
    fill();
    type('Hostname', 'https://Nodes.Acme.com/');
    expect(document.body.textContent).toContain('dq.nodes.acme.com');
    next();
    await waitFor(() => expect(sent(CREATE)).toHaveLength(1));
    expect(sent(CREATE)[0]).toMatchObject({ hostname: 'nodes.acme.com' });
  });

  it('ties an error and the help to their field', async () => {
    renderWithQuery(<ByoSetup />);
    const name = screen.getByLabelText('Node name');
    expect(name).toHaveAccessibleDescription(en.form.nodeIdHelp);
    fill();
    type('Node name', 'Acme');
    next();
    await waitFor(() =>
      expect(name).toHaveAccessibleDescription(
        `${en.validation.nodeId.format} ${en.form.nodeIdHelp}`,
      ),
    );
    expect(screen.getByLabelText('Region')).not.toHaveAttribute('aria-describedby');
  });

  it.each([
    [
      'hostname',
      'hostname is used by another node. If the domain is yours, write to developer-support@dimo.org',
      en.validation.hostname.taken.replace('{email}', 'developer-support@dimo.org'),
    ],
    [
      'hostname',
      'use a name below your domain, such as nodes.acme.co.uk',
      en.validation.hostname.tooShallow,
    ],
    [
      'hostname',
      'use a hostname on a domain of your own',
      en.validation.hostname.reserved,
    ],
    ['hostname', 'something new', en.validation.refused],
    ['region', 'region must be one of us-east-1', en.validation.region],
    [
      'notifyEmail',
      'an email address is required, with only letters, digits and . _ % + - before the @',
      en.validation.notifyEmail.plain,
    ],
  ])('says why node-control refused the %s: %s', async (field, message, copy) => {
    mockApi({ [CREATE]: refusal(400, 'invalid', { field, message }) });
    renderWithQuery(<ByoSetup />);
    fill();
    next();
    expect(await screen.findByText(copy)).toHaveClass('error-message');
  });

  it.each([
    ['mode', 'managed mode is not available yet', en.errors.managedUnavailable],
    ['cloud', 'cloud must be aws or gcp', en.errors.refused],
    [undefined, 'unknown field x', en.errors.refused],
  ])(
    'says so by the button when it is about no field: %s',
    async (field, message, copy) => {
      mockApi({ [CREATE]: refusal(400, 'invalid', { field, message }) });
      renderWithQuery(<ByoSetup />);
      fill();
      next();
      expect(await screen.findByRole('alert')).toHaveTextContent(copy);
    },
  );

  it("shows node-control's refused hostname under the field", async () => {
    mockApi({ [CREATE]: refusal(400, 'invalid', { field: 'hostname' }) });
    renderWithQuery(<ByoSetup />);
    fill();
    next();
    expect(await screen.findByText(/DIMO didn't accept this value/)).toBeInTheDocument();
    expect(screen.getByLabelText('Hostname')).toHaveAttribute('aria-invalid', 'true');
  });
});
