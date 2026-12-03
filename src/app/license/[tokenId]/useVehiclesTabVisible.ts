import { useTeam } from '@/hooks/useTeam';
import { TEAM_DATA_ACCESS_ENABLED } from '@/utils/featureFlags';
import { visibleTabs } from './licenseRoutes';

export const useVehiclesTabVisible = () => {
  const { isMember } = useTeam();
  return visibleTabs({
    isMember,
    dataAccessEnabled: TEAM_DATA_ACCESS_ENABLED,
  }).includes('vehicles');
};
