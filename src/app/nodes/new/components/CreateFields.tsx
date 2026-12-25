'use client';

import React, { type FC } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { UseFormRegisterReturn } from 'react-hook-form';
import { Field } from '@/app/nodes/components/Field';
import { REGIONS } from '@/app/nodes/components/regions';
import { Spinner } from '@/app/nodes/components/Spinner';
import { ErrorLine } from '@/app/nodes/components/ui';
import { Button } from '@/components/Button';
import { NativeSelect } from '@/components/NativeSelect';
import { TextField } from '@/components/TextField';
import type { NodeCloud } from '@/types/node';

interface FieldProps {
  registration: UseFormRegisterReturn;
  error?: string;
}

export const NodeNameField: FC<FieldProps> = ({ registration, error }) => {
  const t = useTranslations('nodes');
  return (
    <Field label={t('form.nodeId')} error={error} help={t('form.nodeIdHelp')}>
      <TextField
        {...registration}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={20}
        aria-invalid={!!error}
      />
    </Field>
  );
};

export const RegionField: FC<FieldProps & { cloud: NodeCloud }> = ({
  registration,
  error,
  cloud,
}) => {
  const t = useTranslations('nodes');
  return (
    <Field label={t('form.region')} error={error}>
      <NativeSelect {...registration} aria-invalid={!!error}>
        {REGIONS[cloud].map(({ id, labelKey }) => (
          <option key={id} value={id}>
            {t('form.regionOption', { id, place: t(labelKey) })}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );
};

export const NotifyEmailField: FC<FieldProps> = ({ registration, error }) => {
  const t = useTranslations('nodes');
  return (
    <Field label={t('form.notifyEmail')} error={error} help={t('form.notifyEmailHelp')}>
      <TextField
        {...registration}
        type="email"
        autoComplete="email"
        aria-invalid={!!error}
      />
    </Field>
  );
};

export const CreateActions: FC<{
  submitLabel: string;
  submitting: boolean;
  // The node being looked for after its create got no answer.
  checking: string | null;
  error: string | null;
}> = ({ submitLabel, submitting, checking, error }) => {
  const t = useTranslations('nodes');
  const tCommon = useTranslations('common');
  const router = useRouter();
  return (
    <>
      {error && <ErrorLine>{error}</ErrorLine>}
      {checking && (
        <p role="status" className="flex items-center gap-2 text-body-sm text-fg">
          <Spinner />
          {t('create.checking', { id: checking })}
        </p>
      )}
      <div className="mt-2 grid grid-cols-2 gap-4">
        <Button
          type="button"
          variant="secondary"
          disabled={submitting}
          onClick={() => router.push('/nodes/new')}
        >
          {tCommon('actions.back')}
        </Button>
        <Button type="submit" loading={submitting}>
          {submitLabel}
        </Button>
      </div>
    </>
  );
};
