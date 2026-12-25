import { redirect } from 'next/navigation';
import { NODES_MANAGED_ENABLED } from '@/utils/featureFlags';
import { ManagedSetup } from './components/ManagedSetup';

const NewManagedNodePage = () => {
  if (!NODES_MANAGED_ENABLED) redirect('/nodes/new');
  return <ManagedSetup />;
};

export default NewManagedNodePage;
