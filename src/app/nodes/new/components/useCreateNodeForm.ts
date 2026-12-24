'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { useForm, type DefaultValues, type Path } from 'react-hook-form';
import { SUPPORT_EMAIL } from '@/app/nodes/components/docs';
import { useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { useCreateNode } from '@/hooks/useNodeActions';
import { useGlobalAccount } from '@/hooks/useGlobalAccount';
import type { CreateNodeInput } from '@/types/node';
import { validateEmail, validateNodeId } from '@/utils/nodeValidation';
import { INVALID_KEY, invalidKey } from '@/utils/nodeErrors';
import { asNodeError, mayHaveWorked } from '@/utils/nodeRequest';
import {
  currentNodes,
  forgetPending,
  readPending,
  rememberFailed,
  rememberSent,
  settleCreate,
  type PendingCreate,
} from './pendingCreate';

export interface CommonFields {
  nodeId: string;
  region: string;
  notifyEmail: string;
}

// The fields that show an error of their own.
const SHOWN = [
  'nodeId',
  'region',
  'hostname',
  'gcpProject',
  'awsAccountId',
  'notifyEmail',
];

/**
 * What both create forms share: the account's email as the default for
 * notices, node-control's refusals shown where they belong, and the way to the
 * new node's page. One create at a time, and never a second one before it is
 * known what became of the last.
 */
export const useCreateNodeForm = <T extends CommonFields>(
  defaultValues: T,
  toInput: (values: T) => CreateNodeInput,
) => {
  const t = useTranslations('nodes');
  const router = useRouter();
  const errorText = useNodeErrorText();
  const create = useCreateNode();
  const client = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  // The node whose creation got no answer, while the page looks for it.
  const [checking, setChecking] = useState<string | null>(null);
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

  // A click can come before the page shows the last one's effect. Stays set once
  // the new node's page is on its way.
  const busy = useRef(false);
  const start = () => {
    busy.current = true;
    setWorking(true);
  };
  const stop = useCallback(() => {
    busy.current = false;
    setWorking(false);
  }, []);

  const open = useCallback(
    (nodeId: string) => {
      forgetPending();
      router.push(`/nodes/${nodeId}`);
    },
    [router],
  );

  /** Whether a create may be sent: finds the last one's node, and opens it. */
  const settle = useCallback(
    async (pending: PendingCreate, signal: AbortSignal): Promise<boolean> => {
      setChecking(pending.nodeId);
      const outcome = await settleCreate(client, pending, signal);
      if (signal.aborted) return false;
      if (outcome === 'created') {
        open(pending.nodeId);
        return false;
      }
      setChecking(null);
      if (outcome === 'absent') {
        forgetPending();
        return true;
      }
      setFormError(t('create.unknown', { id: pending.nodeId }));
      stop();
      return false;
    },
    [client, open, stop, t],
  );

  const leaving = useRef(new AbortController());
  useEffect(() => {
    const controller = new AbortController();
    leaving.current = controller;
    // The page was reloaded, or left, before an answer came.
    const pending = readPending();
    if (pending) {
      start();
      void settle(pending, controller.signal).then((mayCreate) => {
        if (!mayCreate) return;
        setFormError(t('create.notCreated', { id: pending.nodeId }));
        stop();
      });
    }
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  const send = async (values: T, signal: AbortSignal) => {
    const last = readPending();
    if (last && !(await settle(last, signal))) return;
    const sent = rememberSent(values.nodeId);
    try {
      const { nodeId } = await create.mutateAsync(toInput(values));
      if (signal.aborted) forgetPending();
      else open(nodeId);
      return;
    } catch (thrown) {
      const error = asNodeError(thrown);
      if (mayHaveWorked(error)) {
        const failed = rememberFailed(sent);
        if (signal.aborted || !(await settle(failed, signal))) return;
        setFormError(t('create.notCreated', { id: values.nodeId }));
      } else {
        forgetPending();
        await showRefusal(error, values);
      }
      stop();
    }
  };

  const showRefusal = async (error: ReturnType<typeof asNodeError>, values: T) => {
    const action = toInput(values).mode === 'managed' ? 'create-managed' : 'create';
    if (error.code === 'id-taken') {
      const mine = (await currentNodes(client))?.some(({ id }) => id === values.nodeId);
      const message = mine ? t('errors.idYours') : errorText(error, action);
      setError('nodeId' as Path<T>, { message }, { shouldFocus: true });
    } else if (error.code === 'invalid') {
      const key = invalidKey(error.field ?? '', error.upstreamMessage);
      const about = { email: SUPPORT_EMAIL };
      if (error.field && SHOWN.includes(error.field) && error.field in values) {
        setError(
          error.field as Path<T>,
          { message: t(key, about) },
          { shouldFocus: true },
        );
      } else {
        // Nothing on the form to point at.
        setFormError(t(key === INVALID_KEY ? 'errors.refused' : key, about));
      }
    } else {
      setFormError(errorText(error, action));
    }
  };

  const onSubmit = form.handleSubmit(async (values) => {
    if (busy.current) return;
    setFormError(null);
    start();
    await send(values, leaving.current.signal);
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
    submitting: working,
    checking,
  };
};
