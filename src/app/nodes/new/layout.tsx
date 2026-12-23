import type { ReactNode } from 'react';
import { NewNodeGate } from '../NodesGate';

const NewNodeLayout = ({ children }: Readonly<{ children: ReactNode }>) => (
  <NewNodeGate>{children}</NewNodeGate>
);

export default NewNodeLayout;
