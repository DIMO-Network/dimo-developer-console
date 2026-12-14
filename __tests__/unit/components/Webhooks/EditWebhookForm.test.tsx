import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';

import { EditWebhookForm } from '@/components/Webhooks/edit/EditWebhookForm';
import type { Webhook, WebhookFormInput } from '@/types/webhook';

const mockSubmitForm = jest.fn();

jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }));
jest.mock('@/utils/devJwt', () => ({ getDevJwt: () => 'jwt' }));
jest.mock('@/hooks/queries/useWebhooks', () => ({ invalidateQuery: jest.fn() }));
jest.mock('@/hoc/EditWebhookProvider', () => ({
  useEditWebhookContext: () => ({ onCancel: jest.fn(), submitForm: mockSubmitForm }),
}));
jest.mock('@/components/Webhooks/edit/WebhookVehicles', () => ({
  WebhookVehicles: () => null,
}));
// Fields unrelated to the target URL, stubbed to keep the test focused.
jest.mock('@/components/Webhooks/fields', () => {
  const actual = jest.requireActual('@/components/Webhooks/fields');
  return {
    ...actual,
    CELBuilder: () => null,
    WebhookServiceField: () => null,
    WebhookCooldownField: () => null,
  };
});

const savedURL = 'https://example.com/current';
const webhook = { id: 'wh-1', service: 'events', targetURL: savedURL } as Webhook;

const Harness = () => {
  const methods = useForm<WebhookFormInput>({
    defaultValues: {
      service: 'events',
      coolDownPeriod: 30,
      description: 'desc',
      displayName: 'name',
      targetURL: savedURL,
      cel: { operator: 'AND', conditions: [] },
    },
  });
  return (
    <FormProvider {...methods}>
      <EditWebhookForm webhook={webhook} clientId="client" />
    </FormProvider>
  );
};

const targetInput = () =>
  screen.getByPlaceholderText('Enter the URL where you want to receive events');
const tokenInput = () => screen.queryByPlaceholderText('Enter a verification token');
const save = () => screen.getByRole('button', { name: 'Save changes' });

describe('EditWebhookForm verification token', () => {
  it('asks for a verification token only while the target URL differs from the saved one', () => {
    render(<Harness />);
    expect(tokenInput()).toBeNull();

    fireEvent.change(targetInput(), { target: { value: 'https://example.com/new' } });
    expect(tokenInput()).not.toBeNull();

    fireEvent.change(targetInput(), { target: { value: savedURL } });
    expect(tokenInput()).toBeNull();
  });

  it('does not submit a target URL change without a token', async () => {
    render(<Harness />);
    fireEvent.change(targetInput(), { target: { value: 'https://example.com/new' } });
    await act(async () => {
      fireEvent.submit(save().closest('form')!);
    });
    expect(mockSubmitForm).not.toHaveBeenCalled();
  });

  it('submits a target URL change with the token', async () => {
    render(<Harness />);
    fireEvent.change(targetInput(), { target: { value: 'https://example.com/new' } });
    fireEvent.change(tokenInput()!, { target: { value: 'tok' } });
    await act(async () => {
      fireEvent.submit(save().closest('form')!);
    });
    expect(mockSubmitForm).toHaveBeenCalledWith(
      expect.objectContaining({
        targetURL: 'https://example.com/new',
        verificationToken: 'tok',
      }),
      webhook,
      'jwt',
    );
  });

  it('drops the token when the URL is changed back', async () => {
    render(<Harness />);
    fireEvent.change(targetInput(), { target: { value: 'https://example.com/new' } });
    fireEvent.change(tokenInput()!, { target: { value: 'tok' } });
    fireEvent.change(targetInput(), { target: { value: savedURL } });
    fireEvent.change(screen.getByDisplayValue('desc'), { target: { value: 'changed' } });
    await act(async () => {
      fireEvent.submit(save().closest('form')!);
    });
    expect(mockSubmitForm).toHaveBeenCalledTimes(1);
    expect(mockSubmitForm.mock.calls[0][0]).not.toHaveProperty('verificationToken');
  });
});
