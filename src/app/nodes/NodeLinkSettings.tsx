'use client';

import React, {
  createContext,
  useContext,
  useMemo,
  type FC,
  type PropsWithChildren,
} from 'react';
import type { Node } from '@/types/node';
import {
  linkedNodeControl,
  safeAwsConsoleUrl,
  safeGcpCommand,
  type GcpConsentState,
} from '@/utils/nodeLinks';

interface Settings {
  // A bucket the links may take the runner's template from besides DIMO's.
  testBucket: string | null;
  // Where the runner has to ask for its jobs, and nowhere else.
  nodeControlUrl: string;
}

const LinkSettings = createContext<Settings>({
  testBucket: null,
  nodeControlUrl: 'https://node-control.dimo.xyz',
});

/** What the server knows about the setup links, for the pages that check them. */
export const NodeLinkSettings: FC<PropsWithChildren<Settings>> = ({
  testBucket,
  nodeControlUrl,
  children,
}) => {
  const settings = useMemo(
    () => ({ testBucket, nodeControlUrl }),
    [testBucket, nodeControlUrl],
  );
  return <LinkSettings.Provider value={settings}>{children}</LinkSettings.Provider>;
};

export const useNodeControlUrl = (): string => useContext(LinkSettings).nodeControlUrl;

/**
 * Checks node-control's link to a node's stack; null when it isn't one, or
 * when it would have the runner take its jobs from somewhere else.
 */
export const useSafeAwsUrl = (node: Node) => {
  const { testBucket, nodeControlUrl } = useContext(LinkSettings);
  return (page: 'create' | 'update', url: string | undefined): string | null => {
    const safe = safeAwsConsoleUrl(url, page, node, testBucket);
    const asks = safe && linkedNodeControl(safe);
    return asks && asks !== nodeControlUrl ? null : safe;
  };
};

/** Checks node-control's setup command for a node on Google Cloud, and adds the consents. */
export const useSafeGcpCommand = (node: Node) => {
  const nodeControlUrl = useNodeControlUrl();
  return (sent: string | undefined, consent: GcpConsentState, mayHaveToken?: boolean) =>
    safeGcpCommand(sent, node, nodeControlUrl, consent, mayHaveToken);
};
