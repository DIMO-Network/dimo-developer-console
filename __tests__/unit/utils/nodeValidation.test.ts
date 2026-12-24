const flags = { NODES_ZONE: '' };
jest.mock('@/utils/featureFlags', () => ({
  get NODES_ZONE() {
    return flags.NODES_ZONE;
  },
}));

import {
  managedHosts,
  normalizeHostname,
  validateAwsAccountId,
  validateEmail,
  validateGcpProject,
  validateHostname,
  validateNodeId,
} from '@/utils/nodeValidation';

describe('node form validation', () => {
  beforeEach(() => {
    flags.NODES_ZONE = '';
  });

  it.each([
    ['acme-fleet', null],
    ['abc', null],
    ['', 'required'],
    ['Acme', 'format'],
    ['a', 'format'],
    ['-ab', 'format'],
    ['ab-', 'format'],
    ['1ab', 'format'],
    ['a'.repeat(20), null],
    ['a'.repeat(21), 'format'],
  ])('node id %s: %s', (value, code) => expect(validateNodeId(value)).toBe(code));

  it.each([
    ['nodes.acme.com', null],
    ['NODES.ACME.COM.', null],
    ['', 'required'],
    ['acme.com', 'tooShallow'],
    ['a..b.com', 'format'],
    ['_x.acme.com', 'format'],
    ['https://nodes.acme.com', null],
    ['https://acme.com/', 'tooShallow'],
    ['https://', 'required'],
    [`${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.xacme.com`, 'format'],
    ['x.dimo.xyz', 'reserved'],
    ['dimo.zone', 'reserved'],
    ['nodes.notdimo.xyz', null],
    ['acme.n1.dimonodes.net', null],
  ])('hostname %s: %s', (value, code) => expect(validateHostname(value)).toBe(code));

  // Copied from an address bar, or from a DNS provider's page.
  it.each([
    ['https://nodes.acme.com/', 'nodes.acme.com'],
    [' HTTP://Nodes.Acme.com:8443/graphql?x=1#y ', 'nodes.acme.com'],
    ['nodes.acme.com/', 'nodes.acme.com'],
    ['*.nodes.acme.com', '*.nodes.acme.com'],
    ['nodes.acme.com.', 'nodes.acme.com'],
    ['nodes acme.com', 'nodes acme.com'],
  ])('takes the host out of %j', (value, hostname) =>
    expect(normalizeHostname(value)).toBe(hostname),
  );

  it("refuses DIMO's managed-node domain once it is set", () => {
    flags.NODES_ZONE = 'dimonodes.net';
    expect(validateHostname('acme.n1.dimonodes.net')).toBe('reserved');
    expect(validateHostname('nodes.acme.com')).toBeNull();
  });

  it.each([
    ['acme-dimo-node', null],
    ['Acme', 'format'],
    ['', 'required'],
  ])('project %s: %s', (value, code) => expect(validateGcpProject(value)).toBe(code));

  it.each([
    ['441023871190', null],
    ['', null],
    ['44102387119', 'format'],
    ['4410-2387-1190', 'format'],
  ])('account id %s: %s', (value, code) =>
    expect(validateAwsAccountId(value)).toBe(code),
  );

  it.each([
    ['ops@acme.com', null],
    [' ops@acme.com ', null],
    ['ops@acme', 'format'],
    ['', 'required'],
    ['  ', 'required'],
    [`${'a'.repeat(250)}@acme.com`, 'format'],
  ])('email %s: %s', (value, code) => expect(validateEmail(value)).toBe(code));

  it('managedHosts names the four services', () => {
    expect(managedHosts('demo-lab', 'dimonodes.net')).toEqual([
      'dq.demo-lab.dimonodes.net',
      'din.demo-lab.dimonodes.net',
      'dauth.demo-lab.dimonodes.net',
      'vt.demo-lab.dimonodes.net',
    ]);
  });
});
