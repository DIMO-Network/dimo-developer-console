'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useForm, type DefaultValues, type Path } from 'react-hook-form';
import { useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { useCreateNode } from '@/hooks/useNodeActions';
import { useGlobalAccount } from '@/hooks/useGlobalAccount';
import type { CreateNodeInput } from '@/types/node';
import { validateEmail, validateNodeId } from '@/utils/nodeValidation';
import { asNodeError } from '@/utils/nodeRequest';

export interface CommonFields {
  nodeId: string;
  region: string;
  notifyEmail: string;
}

/**
 * What both create forms share: the account's email as the default for
 * notices, node-control's refusals shown where they belong, and the way to the
 * new node's page.
 */
export const useCreateNodeForm = <T extends CommonFields>(
  defaultValues: T,
  toInput: (values: T) => CreateNodeInput,
) => {
  const t = useTranslations('nodes');
  const router = useRouter();
  const errorText = useNodeErrorText();
  const create = useCreateNode();
  const [formError, setFormError] = useState<string | null>(null);
  const email = useGlobalAccount().currentUser?.email ?? '';
  const form = useForm<T>({
    defaultValues: { ...defaultValues, notifyEmail: email } as DefaultValues<T>,
  });
  const { setError, resetField } = form;

  // The account can load after the form shows; what was typed stays.
  const emailTyped = form.getFieldState('notifyEmail' as Path<T>, form.formState).isDirty;
  useEffect(() => {
    if (!email || emailTyped) return;
    resetField('notifyEmail' as Path<T>, { defaultValue: email as never });
  }, [email, emailTyped, resetField]);

  /** A register() rule from one of nodeValidation's checks. */
  const rule = (field: string, check: (value: string) => string | null) => ({
    validate: (value: unknown) => {
      const code = check(String(value ?? ''));
      return code ? t(`validation.${field}.${code}`) : true;
    },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      const { nodeId } = await create.mutateAsync(toInput(values));
      router.push(`/nodes/${nodeId}`);
    } catch (thrown) {
      const error = asNodeError(thrown);
      const field = error.code === 'id-taken' ? 'nodeId' : error.field;
      if (field && field in values && ['id-taken', 'invalid'].includes(error.code)) {
        const message =
          error.code === 'id-taken'
            ? errorText(error, 'create')
            : t('validation.refused');
        setError(field as Path<T>, { message }, { shouldFocus: true });
      } else {
        setFormError(errorText(error, 'create'));
      }
    }
  });

  return {
    form,
    rules: {
      nodeId: rule('nodeId', validateNodeId),
      notifyEmail: rule('notifyEmail', validateEmail),
    },
    rule,
    onSubmit,
    formError,
    // Also until the new page takes over, so a second click can't send again.
    submitting: create.isPending || create.isSuccess,
  };
};
