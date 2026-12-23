'use client';

import React, { useState, type FC, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Field } from '@/app/nodes/components/Field';
import { useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { ErrorLine, NodeSection } from '@/app/nodes/components/ui';
import { Button } from '@/components/Button';
import { TextField } from '@/components/TextField';
import { useUpdateNode } from '@/hooks/useNodeActions';
import type { Node } from '@/types/node';
import { invalidKey } from '@/utils/nodeErrors';
import { validateEmail } from '@/utils/nodeValidation';

export const Notices: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const tCommon = useTranslations('common');
  const errorText = useNodeErrorText();
  const update = useUpdateNode(node.id);
  const saved = node.notifyEmail ?? '';
  // Only what the owner typed: a refresh of the node never overwrites it.
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<string | null>(null);
  const value = draft ?? saved;

  const refused =
    update.error?.code === 'invalid' && update.error.field === 'notifyEmail';
  const fieldError =
    invalid ??
    (refused ? t(invalidKey('notifyEmail', update.error?.upstreamMessage)) : undefined);

  const save = (event: FormEvent) => {
    event.preventDefault();
    const code = validateEmail(value);
    setInvalid(code && t(`validation.notifyEmail.${code}`));
    if (code) return;
    const notifyEmail = value.trim();
    update.mutate(
      { notifyEmail },
      {
        onSuccess: () => {
          setDraft(null);
          toast.success(t('notices.saved', { email: notifyEmail }));
        },
      },
    );
  };

  return (
    <NodeSection title={t('notices.title')}>
      <form onSubmit={save} noValidate className="flex flex-col gap-4">
        <Field
          label={t('form.notifyEmail')}
          error={fieldError}
          help={t('form.notifyEmailHelp')}
        >
          <TextField
            type="email"
            autoComplete="email"
            value={value}
            aria-invalid={!!fieldError}
            onChange={({ target }) => {
              setDraft(target.value);
              setInvalid(null);
              update.reset();
            }}
          />
        </Field>
        <Button
          type="submit"
          variant="secondary"
          className="w-fit"
          aria-label={t('notices.save')}
          loading={update.isPending}
          disabled={value.trim() === saved}
        >
          {tCommon('actions.save')}
        </Button>
        {update.error && !refused && (
          <ErrorLine>{errorText(update.error, 'update')}</ErrorLine>
        )}
      </form>
    </NodeSection>
  );
};
