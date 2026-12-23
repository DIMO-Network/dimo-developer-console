'use client';

import React, { createContext, useContext, type FC, type PropsWithChildren } from 'react';
import type { Node } from '@/types/node';
import { safeAwsConsoleUrl } from '@/utils/nodeLinks';

const TestBucket = createContext<string | null>(null);

/** What the server allows the setup links besides the published template. */
export const NodeLinkSettings: FC<PropsWithChildren<{ testBucket: string | null }>> = ({
  testBucket,
  children,
}) => <TestBucket.Provider value={testBucket}>{children}</TestBucket.Provider>;

/** Checks node-control's link to a node's stack; null when it isn't one. */
export const useSafeAwsUrl = (node: Node) => {
  const testBucket = useContext(TestBucket);
  return (page: 'create' | 'update', url: string | undefined) =>
    safeAwsConsoleUrl(url, page, node, testBucket);
};
