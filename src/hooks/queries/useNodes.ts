import { useQuery } from '@tanstack/react-query';
import { NODES_ENABLED } from '@/utils/featureFlags';
import { fetchJson } from '@/utils/fetchJson';

export const NODES_ACCESS_KEY = ['nodes-access'] as const;

interface NodesAccess {
  allowed: boolean;
  hasNodes: boolean;
  isLoading: boolean;
}

const NO_ACCESS: NodesAccess = { allowed: false, hasNodes: false, isLoading: false };

const useNodesAccessQuery = (): NodesAccess => {
  const { data, isLoading } = useQuery({
    queryKey: NODES_ACCESS_KEY,
    queryFn: () => fetchJson<Omit<NodesAccess, 'isLoading'>>('/api/me/nodes'),
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
  return {
    allowed: data?.allowed ?? false,
    hasNodes: data?.hasNodes ?? false,
    isLoading,
  };
};

/**
 * Whether the account may deploy a node, and whether it already has one. The
 * flag is fixed at build time, so the menu runs no query at all without it.
 */
export const useNodesAccess: () => NodesAccess = NODES_ENABLED
  ? useNodesAccessQuery
  : () => NO_ACCESS;
