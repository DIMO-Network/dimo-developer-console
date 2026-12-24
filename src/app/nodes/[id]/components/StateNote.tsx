'use client';

import React, { type FC } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { SUPPORT_EMAIL } from '@/app/nodes/components/docs';
import { Hint, Notice, WithName } from '@/app/nodes/components/ui';
import { useNodeMessage } from '@/app/nodes/components/useNodeMessage';
import type { Node } from '@/types/node';
import { hostnameTaken, runnerPaused } from '@/utils/nodeLinks';
import { RunnerPausedNotice } from './RunnerPausedNotice';

/** What holds up a node that is being set up, above everything else on its page. */
export const StateNote: FC<{ node: Node }> = ({ node }) => {
  const message = useNodeMessage()(node.stateMessage, { mode: node.mode });
  if (runnerPaused(node)) return <RunnerPausedNotice node={node} />;
  if (hostnameTaken(node)) return <HostnameTaken node={node} />;
  return (
    message && <Notice title={<WithName text={message.text} name={SUPPORT_EMAIL} />} />
  );
};

/**
 * Its records are right, but another node proved the hostname first and keeps
 * it until it is gone. DIMO doesn't say whose that one is.
 */
const HostnameTaken: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const hostname = node.hostname ?? node.id;
  return (
    <Notice
      title={<WithName text={t('records.taken.title', { hostname })} name={hostname} />}
    >
      <p className="text-body-sm text-fg">{t('records.taken.body')}</p>
      <ul className="flex list-disc flex-col gap-2 pl-5 text-body-sm text-fg">
        <li>
          {t.rich('records.taken.yours', {
            link: (chunks) => (
              <Link href="/nodes" className="text-ink underline underline-offset-2">
                {chunks}
              </Link>
            ),
          })}
        </li>
        <li>{t('records.taken.other')}</li>
      </ul>
      <DomainIsYours />
    </Notice>
  );
};

/** Who to write to when another node has the hostname, and the domain is the owner's. */
export const DomainIsYours: FC = () => {
  const t = useTranslations('nodes');
  return (
    <Hint>
      <WithName
        text={t('records.taken.help', { email: SUPPORT_EMAIL })}
        name={SUPPORT_EMAIL}
      />
    </Hint>
  );
};
