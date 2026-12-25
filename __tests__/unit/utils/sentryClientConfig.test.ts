import type { BrowserOptions, ErrorEvent, EventHint } from '@sentry/nextjs';

jest.mock('@sentry/nextjs', () => ({
  init: jest.fn(),
  addEventProcessor: jest.fn(),
  addIntegration: jest.fn(),
  replayIntegration: jest.fn((options: unknown) => ({ options })),
}));
jest.mock('@/utils/whenIdle', () => ({ whenIdle: jest.fn() }));

import * as Sentry from '@sentry/nextjs';
import { whenIdle } from '@/utils/whenIdle';
import { REPLAY_OPTIONS } from '@/utils/replayOptions';
import '@/instrumentation-client';

// What the browser really starts Sentry with. A setup link holds a token that
// connects a cloud account, and a connect link a code that sends vehicles' data.
const TOKEN = 'enroll-TOKEN_9f2';
const URL_ = `https://us-east-2.console.aws.amazon.com/x#/create?param_EnrollmentToken=${TOKEN}`;
// Read as it loads: Jest clears its mocks before each test.
const options = jest.mocked(Sentry.init).mock.calls[0][0] as BrowserOptions;
const [processor] = jest.mocked(Sentry.addEventProcessor).mock.calls[0];
const [loadReplay] = jest.mocked(whenIdle).mock.calls[0];

describe('instrumentation-client', () => {
  it('sends no node secret in an event', async () => {
    const event = { type: undefined, message: `could not open ${URL_}` } as ErrorEvent;
    const sent = await options.beforeSend!(event, {} as EventHint);
    expect(JSON.stringify(sent)).toContain('could not open');
    expect(JSON.stringify(sent)).not.toContain(TOKEN);
  });

  it('nor in a span', () => {
    const span = { name: `GET ${URL_}`, attributes: { url: URL_ } };
    const sent = options.beforeSendSpan!(span as never);
    expect(JSON.stringify(sent)).toContain('GET');
    expect(JSON.stringify(sent)).not.toContain(TOKEN);
  });

  it("nor in a replay's list of pages", () => {
    const sent = processor({ type: 'replay_event', urls: [URL_] } as never, {});
    expect(JSON.stringify(sent)).not.toContain(TOKEN);
  });

  it("records with the console's own options", async () => {
    await loadReplay();
    expect(Sentry.replayIntegration).toHaveBeenCalledWith(REPLAY_OPTIONS);
    expect(Sentry.addIntegration).toHaveBeenCalledWith({ options: REPLAY_OPTIONS });
  });
});
