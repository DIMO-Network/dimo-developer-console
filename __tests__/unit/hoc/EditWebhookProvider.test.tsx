import React from 'react';
import { act, renderHook } from '@testing-library/react';

import {
  EditWebhookContextProvider,
  useEditWebhookContext,
} from '@/hoc/EditWebhookProvider';
import { updateWebhook } from '@/services/webhook';
import type { Webhook, WebhookFormInput } from '@/types/webhook';

jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: jest.fn() }) }));
jest.mock('@/services/webhook', () => ({ updateWebhook: jest.fn() }));

const savedURL = 'https://example.com/current';

const webhook = {
  id: 'wh-1',
  service: 'events',
  metricName: 'behavior.harshBraking',
  targetURL: savedURL,
} as Webhook;

const formWith = (overrides: Partial<WebhookFormInput>): WebhookFormInput => ({
  service: 'events',
  coolDownPeriod: 30,
  description: 'desc',
  targetURL: savedURL,
  cel: {
    operator: 'AND',
    conditions: [{ field: 'behavior.harshBraking', operator: '', value: '' }],
  },
  ...overrides,
});

const submit = async (formData: WebhookFormInput) => {
  const { result } = renderHook(() => useEditWebhookContext(), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <EditWebhookContextProvider>{children}</EditWebhookContextProvider>
    ),
  });
  await act(() => result.current.submitForm(formData, webhook, 'jwt'));
  return (updateWebhook as jest.Mock).mock.calls[0][1];
};

describe('EditWebhookProvider submitForm', () => {
  it('sends verificationToken with a changed target URL', async () => {
    const body = await submit(
      formWith({ targetURL: 'https://example.com/new', verificationToken: 'tok' }),
    );
    expect(body).toMatchObject({
      targetURL: 'https://example.com/new',
      verificationToken: 'tok',
    });
  });

  it('leaves verificationToken out when the target URL is unchanged', async () => {
    const body = await submit(
      formWith({ verificationToken: 'stale', description: 'new' }),
    );
    expect(body).toMatchObject({ targetURL: savedURL, description: 'new' });
    expect(body).not.toHaveProperty('verificationToken');
  });
});
