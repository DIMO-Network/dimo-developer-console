'use client';

import React, { useId, type FC, type PropsWithChildren } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ExternalButton, Hint } from '@/app/nodes/components/ui';
import { Button } from '@/components/Button';
import { CheckboxField } from '@/components/CheckboxField';
import { CopyableRow } from '@/components/CopyableRow';
import { Label } from '@/components/Label';
import { TextField } from '@/components/TextField';
import { endOfDayUtc, gcpConsentCommand, type GcpConsentState } from '@/utils/nodeLinks';
import type { GcpConsentControl } from './useGcpConsent';

/** Under every bootstrap command: what it allows, and that the rest is turned off. */
export const GcpConsentSummary: FC<{ consent: GcpConsentState }> = ({ consent }) => {
  const t = useTranslations('nodes');
  const format = useFormatter();
  const { allowDestroy, supportUntil } = consent;
  return (
    <Hint>
      {t('gcp.consentSummary', {
        destroy: allowDestroy ? 'allowed' : 'refused',
        support: supportUntil ? 'on' : 'off',
        date: supportUntil
          ? format.dateTime(new Date(supportUntil), {
              dateStyle: 'medium',
              timeZone: 'UTC',
            })
          : '',
      })}
    </Hint>
  );
};

export const AllowDestroyCheckbox: FC<GcpConsentControl> = ({
  consent,
  setAllowDestroy,
}) => {
  const t = useTranslations('nodes');
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <CheckboxField
        id={id}
        checked={consent.allowDestroy}
        onChange={(event) => setAllowDestroy(event.target.checked)}
      />
      <label htmlFor={id} className="cursor-pointer text-body-sm text-fg">
        {t('gcp.allowDestroy')}
      </label>
    </div>
  );
};

export const GcpConsentControls: FC<GcpConsentControl> = (control) => {
  const t = useTranslations('nodes');
  const { consent, setSupportUntil } = control;
  return (
    <div className="flex flex-col gap-4">
      <AllowDestroyCheckbox {...control} />
      <div className="flex flex-wrap items-end gap-2">
        <Label>
          {t('gcp.supportUntil')}
          <TextField
            type="date"
            value={consent.supportUntil?.slice(0, 10) ?? ''}
            onChange={({ target }) =>
              setSupportUntil(target.value ? endOfDayUtc(target.value) : null)
            }
          />
        </Label>
        {consent.supportUntil && (
          <Button type="button" variant="ghost" onClick={() => setSupportUntil(null)}>
            {t('gcp.clearSupport')}
          </Button>
        )}
      </div>
    </div>
  );
};

// The number lines up with the first line or button beside it.
const Step: FC<PropsWithChildren<{ number: number }>> = ({ number, children }) => (
  <li className="flex gap-3">
    <span aria-hidden="true" className="flex h-10 shrink-0 items-center text-muted">
      {number}.
    </span>
    <div className="flex min-w-0 flex-1 flex-col gap-2">{children}</div>
  </li>
);

/** One command to run in the Cloud Shell checkout of the runner repository. */
export const CloudShellCommand: FC<{
  href: string | null;
  command: string;
  variant?: 'primary' | 'secondary';
  note?: string;
}> = ({ href, command, variant, note }) => {
  const t = useTranslations('nodes');
  return (
    <ol className="flex flex-col gap-3 text-body-sm text-fg">
      <Step number={1}>
        <ExternalButton href={href} variant={variant}>
          {t('gcp.openCloudShell')}
        </ExternalButton>
        {note && <Hint>{note}</Hint>}
      </Step>
      <Step number={2}>
        <p className="min-h-10 content-center">
          {t.rich('gcp.signIn', {
            code: (chunks) => <code className="font-mono text-code">{chunks}</code>,
          })}
        </p>
        <CopyableRow value={command} />
      </Step>
    </ol>
  );
};

/** A bootstrap command with the page's consents, and what they come to. */
export const GcpBootstrapCommand: FC<{
  href: string | null;
  base: string;
  consent: GcpConsentState;
  variant?: 'primary' | 'secondary';
  note?: string;
}> = ({ base, consent, ...props }) => (
  <div className="flex flex-col gap-2">
    <CloudShellCommand command={gcpConsentCommand(base, consent)} {...props} />
    <GcpConsentSummary consent={consent} />
  </div>
);
