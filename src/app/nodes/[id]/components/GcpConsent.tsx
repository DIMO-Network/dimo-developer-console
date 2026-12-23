'use client';

import React, { useId, type FC } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { BadLink, ExternalButton, Hint, RICH, Steps } from '@/app/nodes/components/ui';
import { useNodeControlUrl, useSafeGcpCommand } from '@/app/nodes/NodeLinkSettings';
import { Button } from '@/components/Button';
import { CheckboxField } from '@/components/CheckboxField';
import { CopyableRow } from '@/components/CopyableRow';
import { Label } from '@/components/Label';
import { TextField } from '@/components/TextField';
import type { Node } from '@/types/node';
import { endOfDayUtc, type GcpConsentState } from '@/utils/nodeLinks';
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
  // Null when the page refused it.
  command: string | null;
  // The command connects the runner: the page goes on once it is done.
  connects?: boolean;
  secret?: boolean;
}> = ({ href, command, connects, secret }) => {
  const t = useTranslations('nodes');
  const nodeControlUrl = useNodeControlUrl();
  if (!command) return <BadLink command />;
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

/**
 * The setup command as this page checked it, with the page's consents, and what
 * they come to. sent is node-control's.
 */
export const GcpBootstrapCommand: FC<{
  node: Node;
  href: string | null;
  sent: string | undefined;
  control: GcpConsentControl;
  connects?: boolean;
}> = ({ node, href, sent, control, connects }) => {
  const t = useTranslations('nodes');
  const { consent, destroyAllowedNow } = control;
  const command = useSafeGcpCommand(node)(sent, consent, connects);
  return (
    <div className="flex flex-col gap-2">
      {/* It carries the enrollment token when one was made. */}
      <CloudShellCommand
        href={href}
        command={command}
        connects={connects}
        secret={connects}
      />
      {command && <GcpConsentSummary consent={consent} />}
      {command && destroyAllowedNow && !consent.allowDestroy && (
        <Hint>{t('gcp.destroyAllowedNow')}</Hint>
      )}
    </div>
  );
};
