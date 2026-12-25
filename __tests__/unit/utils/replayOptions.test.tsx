import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/utils/featureFlags', () => ({
  NODES_ZONE: '',
  NODES_CONNECT_PAGE_ENABLED: true,
}));

import * as Sentry from '@sentry/browser';
import { ConnectStep } from '@/app/nodes/[id]/components/ConnectStep';
import { ConnectVehicles } from '@/app/nodes/[id]/components/sections/ConnectVehicles';
import {
  byoNode,
  connection,
  createStackUrl,
  GCP_BASE,
  gcpNode,
  updateStackUrl,
} from '@/app/nodes/__fixtures__/nodes';
import { nodeKeys } from '@/hooks/queries/useNodes';
import { REPLAY_OPTIONS } from '@/utils/replayOptions';
import { cloudShellOpenUrl } from '@/utils/nodeLinks';
import { scrubDeep, scrubSpan } from '@/utils/sentryScrub';

// The real recorder with the console's own options, its output read as it
// would leave the browser.

const TOKEN = 'enroll-TOKEN_9f2';
const CODE = 'vehicle-CODE_7Qx';
const aws = byoNode({
  state: 'pending-connect',
  connection: connection({ state: 'not-connected' }),
});
const gcp = gcpNode({ id: 'gcp-fleet', state: 'pending-connect' });

const sent: string[] = [];
const recorded = async () => {
  await act(() => Sentry.getReplay()!.flush());
  await Sentry.flush(2_000);
  return sent.join('\n');
};

beforeAll(() => {
  // Replay stays off in Node, unless it is a browser with Node inside it.
  Object.assign(process, { type: 'renderer' });
  // jsdom has no performance entries.
  Object.assign(performance, { getEntriesByType: () => [], getEntriesByName: () => [] });
  Sentry.init({
    dsn: 'https://key@sentry.example/1',
    // Nothing else is asked of the network, so what leaves is what's recorded.
    transport: () => ({
      send: async (envelope) => {
        for (const [, payload] of envelope[1]) {
          sent.push(
            typeof payload === 'string'
              ? payload
              : payload instanceof Uint8Array
                ? new TextDecoder().decode(payload)
                : JSON.stringify(payload),
          );
        }
        return { statusCode: 200 };
      },
      flush: async () => true,
    }),
    // As in instrumentation-client.ts.
    beforeSend: (event) => scrubDeep(event),
    beforeSendSpan: scrubSpan,
    replaysSessionSampleRate: 1,
    integrations: (defaults) => [
      // jest.setup.ts takes XMLHttpRequest away, which this one wraps.
      ...defaults.filter(({ name }) => name !== 'BrowserApiErrors'),
      Sentry.replayIntegration({
        ...REPLAY_OPTIONS,
        // Plain text to read; what is recorded is the same.
        useCompression: false,
        minReplayDuration: 0,
      }),
    ],
  });
});
afterAll(() => Sentry.close());

it('records neither the setup links nor the connect link, and does record the page', async () => {
  const client = new QueryClient();
  client.setQueryData(nodeKeys.connect(aws.id), {
    enrollmentToken: TOKEN,
    connect: { awsQuickCreateURL: createStackUrl(aws, { param_EnrollmentToken: TOKEN }) },
  });
  client.setQueryData(nodeKeys.connect(gcp.id), {
    enrollmentToken: TOKEN,
    connect: {
      gcpCloudShellURL: cloudShellOpenUrl(2)!,
      gcpCloudShellCommand: `${GCP_BASE.replace('acme-fleet', gcp.id)} -enrollment-token '${TOKEN}'`,
    },
  });
  const connectUrl = `https://login.dimo.org/connect-node#code=${CODE}&node=acme-fleet`;
  Object.assign(navigator, { clipboard: { writeText: jest.fn() } });

  const page = (links: boolean) => (
    <QueryClientProvider client={client}>
      <a href="https://example.com/control">control</a>
      {links && (
        <>
          <ConnectStep node={aws} mode="connect" />
          <ConnectStep node={gcp} mode="connect" />
          <ConnectVehicles node={byoNode({ connectUrl })} />
          {/* What a link that isn't marked would do. */}
          <a href="https://example.com/?param=UNMARKED">unmarked</a>
        </>
      )}
    </QueryClientProvider>
  );
  // Once in the first snapshot's changes, once in a full snapshot.
  const { rerender } = render(page(false));
  rerender(page(true));
  const open = screen.getByRole('link', { name: 'Open AWS console' });
  expect(open.getAttribute('href')).toContain(TOKEN);
  expect(document.body.textContent).toContain(TOKEN);
  expect(document.body.textContent).toContain(CODE);

  open.addEventListener('click', (event) => event.preventDefault());
  fireEvent.click(open);
  for (const copy of screen.getAllByRole('button', { name: 'Copy' })) {
    fireEvent.click(copy);
  }
  expect(navigator.clipboard.writeText).toHaveBeenCalledWith(connectUrl);
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  let output = await recorded();

  await Sentry.getReplay()!.stop();
  Sentry.getReplay()!.start();
  output += await recorded();

  // It recorded this page, links included, so the lines below mean something.
  expect(output).toContain('https://example.com/control');
  expect(output).toContain('UNMARKED');
  expect(output).not.toContain(TOKEN);
  expect(output).not.toContain(CODE);
});

it('an error or a breadcrumb that names one leaves without it', async () => {
  const urls = [
    createStackUrl(aws, { param_EnrollmentToken: TOKEN }),
    updateStackUrl(aws),
    `https://login.dimo.org/connect-node#code=${CODE}&node=acme-fleet`,
    `${GCP_BASE.replace('acme-fleet', gcp.id)} -enrollment-token '${TOKEN}'`,
  ];
  sent.length = 0;
  for (const url of urls) {
    Sentry.addBreadcrumb({ category: 'navigation', data: { to: url }, message: url });
    Sentry.captureException(new Error(`could not open ${url}`), { extra: { url } });
  }
  Sentry.captureMessage('answer', {
    extra: { info: { enrollmentToken: TOKEN, connectUrl: urls[2] } },
  });
  const output = await recorded();
  expect(output).toContain('could not open');
  expect(output).toContain('[secret]');
  expect(output).not.toContain(TOKEN);
  expect(output).not.toContain(CODE);
});
