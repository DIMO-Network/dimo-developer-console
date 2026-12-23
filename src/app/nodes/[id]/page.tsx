'use client';

import React, { use, type FC } from 'react';
import { NodeView } from './components/NodeView';

const NodePage: FC<{ params: Promise<{ id: string }> }> = ({ params }) => {
  const { id } = use(params);
  return <NodeView id={decodeURIComponent(id)} />;
};

export default NodePage;
