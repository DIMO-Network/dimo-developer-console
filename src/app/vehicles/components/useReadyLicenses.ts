import { useValidDeveloperLicenses } from '@/components/Webhooks/hooks/useValidDeveloperLicenses';
import { useGlobalAccount } from '@/hooks/useGlobalAccount';

// The license query is skipped (not loading, no licenses) until the user's
// smart contract address is known; count that time as loading.
export const useReadyLicenses = () => {
  const { currentUser } = useGlobalAccount();
  const result = useValidDeveloperLicenses();
  return { ...result, loading: result.loading || !currentUser?.smartContractAddress };
};
