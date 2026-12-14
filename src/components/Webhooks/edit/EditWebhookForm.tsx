import { useTranslations } from 'next-intl';
import { Button } from '@/components/Button';
import React from 'react';
import { Webhook, WebhookFormInput } from '@/types/webhook';
import { useFormContext } from 'react-hook-form';
import { useEditWebhookContext } from '@/hoc/EditWebhookProvider';
import { toast } from 'sonner';
import { getDevJwt } from '@/utils/devJwt';
import { invalidateQuery } from '@/hooks/queries/useWebhooks';
import { captureException } from '@sentry/nextjs';
import {
  CELBuilder,
  WebhookDescriptionField,
  WebhookDisplayNameField,
  WebhookCooldownField,
  WebhookServiceField,
  WebhookTargetUriField,
  WebhookVerificationTokenField,
} from '@/components/Webhooks/fields';
import { WebhookVehicles } from '@/components/Webhooks/edit/WebhookVehicles';

export const EditWebhookForm = ({
  webhook,
  clientId,
}: {
  webhook: Webhook;
  clientId: string;
}) => {
  const {
    handleSubmit,
    reset,
    watch,
    formState: { isDirty, isValid, isSubmitting },
  } = useFormContext<WebhookFormInput>();
  // A new target URL has to pass the same verification as at registration,
  // so ask for the token only while the URL differs from the saved one.
  const targetURLChanged = watch('targetURL') !== webhook.targetURL;
  const t = useTranslations('common');
  const { onCancel, submitForm } = useEditWebhookContext();

  const onSubmit = async (formData: WebhookFormInput) => {
    try {
      await submitForm(formData, webhook, getDevJwt(clientId) ?? '');
      toast.success(t('webhooks.edit.updated'));
      invalidateQuery(clientId);
      reset(formData);
    } catch (err) {
      captureException(err);
      toast.error(t('webhooks.edit.updateFailed'));
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-6">
      <WebhookDescriptionField />
      <WebhookDisplayNameField />
      <WebhookTargetUriField />
      {targetURLChanged && <WebhookVerificationTokenField shouldUnregister />}
      <WebhookServiceField />
      <CELBuilder />
      <WebhookCooldownField />
      <WebhookVehicles webhookId={webhook.id} clientId={clientId} />
      <Footer
        isDirty={isDirty}
        isSubmitting={isSubmitting}
        isValid={isValid}
        onCancel={() => onCancel(isDirty)}
      />
    </form>
  );
};

const Footer = ({
  isDirty,
  isValid,
  isSubmitting,
  onCancel,
}: {
  isDirty: boolean;
  isValid: boolean;
  isSubmitting: boolean;
  onCancel: () => void;
}) => {
  const t = useTranslations('common');
  return (
    <div className="flex w-full gap-4">
      <Button
        type="button"
        variant="secondary"
        className="flex-1"
        onClick={onCancel}
        disabled={!isDirty}
      >
        {t('actions.cancel')}
      </Button>
      <Button
        type="submit"
        className="flex-1"
        disabled={!isDirty || !isValid}
        loading={isSubmitting}
      >
        {t('actions.saveChanges')}
      </Button>
    </div>
  );
};
