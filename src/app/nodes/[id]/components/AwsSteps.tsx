'use client';

import React, { type FC, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { SUPPORT_EMAIL } from '@/app/nodes/components/docs';
import { regionLabelKey } from '@/app/nodes/components/regions';
import { ExternalButton, Hint, RICH, Steps, WithName } from '@/app/nodes/components/ui';
import { useNodeControlUrl } from '@/app/nodes/NodeLinkSettings';
import { BreakableText } from '@/components/BreakableText';
import { CopyableRow } from '@/components/CopyableRow';
import type { Node } from '@/types/node';
import { cloudFormationStacksUrl, templateStart } from '@/utils/nodeLinks';

// What to do in AWS's console, for someone who has never opened it. AWS's own
// names stay as AWS writes them, in English, in every language: Quick create
// stack, Update, Make a direct update, Use existing template, Next, Submit.

export const stackNameOf = (node: Node) => node.aws?.stackName ?? `dimo-node-${node.id}`;

/** Opens CloudFormation at the node's stack; nothing for a region that isn't one. */
export const OpenStack: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const href = cloudFormationStacksUrl(node.region, stackNameOf(node));
  return (
    href && <ExternalButton href={href}>{t('paused.openCloudFormation')}</ExternalButton>
  );
};

const RegionStep: FC<{ region: string }> = ({ region }) => {
  const t = useTranslations('nodes');
  const labelKey = regionLabelKey(region);
  return (
    <p>
      {t.rich('awsSteps.region', {
        ...RICH,
        region: labelKey
          ? t('form.regionOption', { id: region, place: t(labelKey) })
          : region,
      })}
    </p>
  );
};

const OpenConsole: FC<{ text: string; href: string }> = ({ text, href }) => {
  const t = useTranslations('nodes');
  return (
    <>
      <p>{text}</p>
      <ExternalButton href={href} variant="primary" secret>
        {t('connect.aws.open')}
      </ExternalButton>
    </>
  );
};

/** An address to compare with one on AWS's page. */
const Address: FC<{ text: string }> = ({ text }) => (
  <p className="rounded-control bg-control px-3 py-2 font-mono text-code text-fg">
    <BreakableText text={text} long="break" />
  </p>
);

/** The start of the template's address, which nobody but DIMO can publish under. */
const TemplateCheck: FC<{ textKey: string; href: string }> = ({ textKey, href }) => {
  const t = useTranslations('nodes');
  return (
    <>
      <p>{t.rich(textKey, RICH)}</p>
      <Address text={templateStart(href)} />
      <Hint>
        <WithName
          text={t('awsSteps.wrongTemplate', { email: SUPPORT_EMAIL })}
          name={SUPPORT_EMAIL}
        />
      </Hint>
    </>
  );
};

/** Where the runner takes its jobs from: a link that says otherwise is refused, and the owner looks too. */
const NodeControlCheck: FC = () => {
  const t = useTranslations('nodes');
  return (
    <>
      <p>{t.rich('awsSteps.nodeControl', RICH)}</p>
      <Address text={useNodeControlUrl()} />
      <Hint>
        <WithName
          text={t('awsSteps.wrongValue', { email: SUPPORT_EMAIL })}
          name={SUPPORT_EMAIL}
        />
      </Hint>
    </>
  );
};

/** Creating the runner's stack from node-control's link, checked before. */
export const CreateStackSteps: FC<{
  node: Node;
  href: string;
  // For a node that already runs: no deploy follows.
  again?: boolean;
}> = ({ node, href, again }) => {
  const t = useTranslations('nodes');
  return (
    <Steps>
      <OpenConsole text={t(again ? 'awsSteps.openSame' : 'awsSteps.open')} href={href} />
      <RegionStep region={node.region} />
      <TemplateCheck textKey="awsSteps.filledIn" href={href} />
      <NodeControlCheck />
      <>
        <p>{t.rich('awsSteps.adminArn', RICH)}</p>
        <Hint>{t('awsSteps.adminArnWhy')}</Hint>
        <Hint>{t.rich('awsSteps.adminArnFind', RICH)}</Hint>
      </>
      <p>{t('awsSteps.scrollDown')}</p>
      <p>{t.rich('awsSteps.acknowledge', RICH)}</p>
      <p>{t.rich('awsSteps.create', RICH)}</p>
      <p>{t.rich('awsSteps.waitCreate', RICH)}</p>
      <p>{t(again ? 'awsSteps.comeBackUpdate' : 'awsSteps.comeBack')}</p>
    </Steps>
  );
};

/** Updating the stack to a newer runner or key from node-control's link, checked before. */
export const UpdateStackSteps: FC<{
  node: Node;
  href: string;
  // To paste if CloudFormation leaves it empty.
  signingKey: string | null;
}> = ({ node, href, signingKey }) => {
  const t = useTranslations('nodes');
  return (
    <Steps>
      <OpenConsole text={t('awsSteps.openSame')} href={href} />
      <RegionStep region={node.region} />
      <TemplateCheck textKey="awsSteps.newTemplate" href={href} />
      {signingKey ? (
        <>
          <p>{t.rich('awsSteps.signingKey', RICH)}</p>
          <CopyableRow value={signingKey} breakable />
        </>
      ) : (
        <p>{t.rich('awsSteps.keepSettings', RICH)}</p>
      )}
      <p>{t.rich('awsSteps.acknowledgeNext', RICH)}</p>
      <p>{t.rich('awsSteps.submit', RICH)}</p>
      <p>{t('awsSteps.comeBackUpdate')}</p>
    </Steps>
  );
};

/** Changing one setting of the runner's stack. */
export const StackSettingSteps: FC<{
  node: Node;
  name: string;
  value: string;
  // A value to copy rather than to type.
  copy?: boolean;
  // A last step, on this page.
  children?: ReactNode;
}> = ({ node, name, value, copy, children }) => {
  const t = useTranslations('nodes');
  return (
    <Steps>
      <>
        <p className="break-words">
          {t.rich('awsSteps.openStack', { ...RICH, stackName: stackNameOf(node) })}
        </p>
        <OpenStack node={node} />
      </>
      <p>{t.rich('awsSteps.update', RICH)}</p>
      {copy ? (
        <>
          <p>{t.rich('awsSteps.setCopied', { ...RICH, name })}</p>
          <CopyableRow value={value} />
        </>
      ) : (
        <p>{t.rich('awsSteps.set', { ...RICH, name, value })}</p>
      )}
      <p>{t.rich('awsSteps.acknowledgeNext', RICH)}</p>
      <p>{t.rich('awsSteps.submit', RICH)}</p>
      {children}
    </Steps>
  );
};
