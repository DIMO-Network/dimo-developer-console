'use client';

import React, { useState, type FC } from 'react';
import { useTranslations } from 'next-intl';
import { Field } from '@/app/nodes/components/Field';
import { Body, ExternalButton, Hint, NodeSection } from '@/app/nodes/components/ui';
import { Button } from '@/components/Button';
import { CopyableRow } from '@/components/CopyableRow';
import { TextField } from '@/components/TextField';
import type { Node } from '@/types/node';
import {
  cloudFormationStacksUrl,
  cloudShellOpenUrl,
  endOfDayUtc,
} from '@/utils/nodeLinks';
import { GcpBootstrapCommand } from '../GcpConsent';
import type { GcpConsentControl } from '../useGcpConsent';

const DAY_MS = 86_400_000;
const daysFromNow = (days: number) =>
  new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

interface Props {
  node: Node;
  control: GcpConsentControl;
}

/** Read-only access for DIMO support, which only the owner's own account can grant. */
export const SupportAccess: FC<Props> = ({ node, control }) => {
  const t = useTranslations('nodes');
  const [date, setDate] = useState(() => daysFromNow(3));
  if (node.mode === 'managed') {
    return (
      <NodeSection title={t('support.title')}>
        <Body>{t('support.managed')}</Body>
      </NodeSection>
    );
  }
  return (
    <NodeSection title={t('support.title')}>
      <Body>{t('support.intro')}</Body>
      {node.gcp && <Body>{t('support.gcpScope')}</Body>}
      <div className="sm:w-60">
        <Field label={t('support.until')}>
          <TextField
            type="date"
            required
            min={daysFromNow(0)}
            value={date}
            onChange={({ target }) => setDate(target.value)}
          />
        </Field>
      </div>
      {node.gcp ? (
        <GcpGrant node={node} control={control} date={date} />
      ) : (
        <AwsGrant node={node} date={date} />
      )}
    </NodeSection>
  );
};

const AwsGrant: FC<{ node: Node; date: string }> = ({ node, date }) => {
  const t = useTranslations('nodes');
  if (!node.aws) return null;
  return (
    <>
      <p className="break-words text-body-sm text-fg">
        {t('support.awsSteps', { stackName: node.aws.stackName })}
      </p>
      {date && <CopyableRow value={endOfDayUtc(date)} />}
      <ExternalButton href={cloudFormationStacksUrl(node.region, node.aws.stackName)}>
        {t('paused.openCloudFormation')}
      </ExternalButton>
      <Hint>{t('support.awsEnd')}</Hint>
    </>
  );
};

const GcpGrant: FC<Props & { date: string }> = ({ node, control, date }) => {
  const t = useTranslations('nodes');
  const { consent, setSupportUntil } = control;
  // The command shows after either choice: ending access takes a run too.
  const [chosen, setChosen] = useState(false);
  const choose = (until: string | null) => {
    setSupportUntil(until);
    setChosen(true);
  };
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          disabled={!date}
          onClick={() => choose(endOfDayUtc(date))}
        >
          {t('support.grant')}
        </Button>
        <Button variant="ghost" onClick={() => choose(null)}>
          {t('support.end')}
        </Button>
      </div>
      {(chosen || consent.supportUntil) && (
        <>
          <p className="text-body-sm text-fg">{t('support.gcpRun')}</p>
          <GcpBootstrapCommand
            href={cloudShellOpenUrl(node.templateVersion)}
            base={node.gcp!.bootstrapCommand}
            consent={consent}
          />
          <Hint>{t('support.gcpKeepsConsent')}</Hint>
        </>
      )}
    </>
  );
};
