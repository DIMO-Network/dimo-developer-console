'use client';

import React, { useId, type FC } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ExternalButton, Hint, RICH, Steps } from '@/app/nodes/components/ui';
import { useNodeControlUrl } from '@/app/nodes/NodeLinkSettings';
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

/** One command to run in the Cloud Shell checkout of the runner repository. */
export const CloudShellCommand: FC<{
  // Null until the runner has said which version it is.
  href: string | null;
  command: string;
  // The command connects the runner: the page goes on once it is done.
  connects?: boolean;
  secret?: boolean;
}> = ({ href, command, connects, secret }) => {
  const t = useTranslations('nodes');
  const nodeControlUrl = useNodeControlUrl();
  if (!href) return <Hint>{t('gcp.noVersion')}</Hint>;
  return (
    <Steps>
      <>
        <p>{t('gcp.open')}</p>
        <ExternalButton href={href} variant={connects ? 'primary' : 'secondary'}>
          {t('gcp.openCloudShell')}
        </ExternalButton>
      </>
      <p>{t.rich('gcp.signIn', RICH)}</p>
      <>
        <p>{t('gcp.run')}</p>
        <CopyableRow value={command} breakable secret={secret} />
      </>
      {connects ? (
        <p>{t.rich('gcp.confirmConnect', { ...RICH, url: nodeControlUrl })}</p>
      ) : (
        <p>{t.rich('gcp.confirm', RICH)}</p>
      )}
      {connects && <p>{t.rich('gcp.comeBack', RICH)}</p>}
    </Steps>
  );
};

/** A bootstrap command with the page's consents, and what they come to. */
export const GcpBootstrapCommand: FC<{
  href: string | null;
  base: string;
  consent: GcpConsentState;
  connects?: boolean;
  secret?: boolean;
}> = ({ base, consent, ...props }) => (
  <div className="flex flex-col gap-2">
    <CloudShellCommand command={gcpConsentCommand(base, consent)} {...props} />
    <GcpConsentSummary consent={consent} />
  </div>
);
