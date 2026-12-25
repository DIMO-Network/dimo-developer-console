import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react';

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
import {
  byoNode,
  mockApi,
  refusal,
  renderWithQuery,
} from '@/app/nodes/__fixtures__/nodes';

// A create whose answer is slow or lost must never lead to a second node.

const CREATE = 'POST /api/nodes';
const LIST = 'GET /api/nodes';
const CREATED = { nodeId: 'acme-fleet', records: [], connect: {} };
const LOST = refusal(502, 'unreachable');
const NODE = '/nodes/acme-fleet';
const originalFetch = global.fetch;
const say = (copy: string, id = 'acme-fleet') => copy.replaceAll('{id}', id);

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const fill = (id = 'acme-fleet') => {
  type('Node name', id);
  type('Hostname', 'nodes.acme.com');
};
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }));
const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

describe('creating a node', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    sessionStorage.clear();
  });
  afterEach(() => jest.useRealTimers());
  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('sends one create for two clicks, and none after it worked', async () => {
    const { sent } = mockApi({ [CREATE]: CREATED });
    renderWithQuery(<ByoSetup />);
    fill();
    next();
    next();
    await wait(10);
    expect(push).toHaveBeenCalledWith(NODE);
    // Still here until the new page takes over.
    fireEvent.submit(document.querySelector('form')!);
    await wait(10);
    expect(sent(CREATE)).toHaveLength(1);
    expect(sessionStorage).toHaveLength(0);
  });

  it('waits for a slow answer instead of giving up', async () => {
    const { sent } = mockApi({
      [CREATE]: () => new Promise((resolve) => setTimeout(resolve, 44_000, CREATED)),
    });
    renderWithQuery(<ByoSetup />);
    fill();
    next();
    await wait(43_000);
    expect(screen.queryByRole('alert')).toBeNull();
    await wait(2_000);
    expect(push).toHaveBeenCalledWith(NODE);
    expect(sent(CREATE)).toHaveLength(1);
  });

  it('opens the node when only the answer was lost, also when the node shows up late', async () => {
    let nodes: unknown[] = [];
    const { sent } = mockApi({ [CREATE]: LOST, [LIST]: () => nodes });
    renderWithQuery(<ByoSetup />);
    fill();
    next();
    await wait(4_000);
    expect(screen.getByRole('status')).toHaveTextContent(say(en.create.checking));
    expect(screen.queryByRole('alert')).toBeNull();
    nodes = [byoNode()];
    await wait(2_010);
    expect(push).toHaveBeenCalledWith(NODE);
    expect(sent(CREATE)).toHaveLength(1);
  });

  it('says the node was not made once that is certain, and lets the owner try again', async () => {
    const { sent } = mockApi({ [CREATE]: LOST, [LIST]: [] });
    renderWithQuery(<ByoSetup />);
    fill();
    next();
    await wait(18_000);
    expect(screen.getByRole('alert')).toHaveTextContent(say(en.create.notCreated));
    expect(push).not.toHaveBeenCalled();
    next();
    await wait(10);
    expect(sent(CREATE)).toHaveLength(2);
  });

  it('sends no other name before it knows what became of the first', async () => {
    let list: unknown = LOST;
    const { sent } = mockApi({ [CREATE]: LOST, [LIST]: () => list });
    renderWithQuery(<ByoSetup />);
    fill();
    next();
    await wait(35_000);
    expect(screen.getByRole('alert')).toHaveTextContent(say(en.create.unknown));
    // The owner picks another name; the first node was made after all.
    list = [byoNode()];
    fill('second-try');
    next();
    await wait(10);
    expect(sent(CREATE)).toHaveLength(1);
    expect(push).toHaveBeenCalledWith(NODE);
  });

  it('finds the node after a reload in the middle of a create', async () => {
    let nodes: unknown[] = [];
    const { sent } = mockApi({
      [CREATE]: () => new Promise(() => undefined),
      [LIST]: () => nodes,
    });
    const first = renderWithQuery(<ByoSetup />);
    fill();
    next();
    await wait(1_000);
    first.unmount();
    renderWithQuery(<ByoSetup />);
    await wait(10);
    expect(screen.getByRole('status')).toHaveTextContent(say(en.create.checking));
    // Nothing goes out meanwhile, whatever the owner types.
    fill('second-try');
    fireEvent.submit(document.querySelector('form')!);
    await wait(10_000);
    nodes = [byoNode()];
    await wait(2_010);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(NODE);
    expect(sent(CREATE)).toHaveLength(1);
  });

  it('lets the owner start over when a reloaded create came to nothing', async () => {
    sessionStorage.setItem(
      'nodes-pending-create',
      JSON.stringify({ nodeId: 'acme-fleet', settledAt: Date.now() + 5_000 }),
    );
    const { sent } = mockApi({ [CREATE]: CREATED, [LIST]: [] });
    renderWithQuery(<ByoSetup />);
    await wait(8_000);
    expect(screen.getByRole('alert')).toHaveTextContent(say(en.create.notCreated));
    fill();
    next();
    await wait(10);
    expect(sent(CREATE)).toHaveLength(1);
    expect(push).toHaveBeenCalledWith(NODE);
  });

  it('a create that finishes after the owner left the page takes them nowhere', async () => {
    mockApi({
      [CREATE]: () => new Promise((resolve) => setTimeout(resolve, 5_000, CREATED)),
    });
    const { unmount } = renderWithQuery(<ByoSetup />);
    fill();
    next();
    await wait(10);
    unmount();
    await wait(6_000);
    expect(push).not.toHaveBeenCalled();
    expect(sessionStorage).toHaveLength(0);
  });

  it.each([
    ['their own', [byoNode()], en.errors.idYours],
    ["someone else's", [], en.errors.idTaken],
  ])('says whose a taken name is: %s', async (_name, nodes, copy) => {
    mockApi({ [CREATE]: refusal(409, 'id-taken'), [LIST]: nodes });
    renderWithQuery(<ByoSetup />);
    fill();
    next();
    await wait(10);
    expect(screen.getByText(copy)).toHaveClass('error-message');
    expect(sessionStorage).toHaveLength(0);
  });
});
