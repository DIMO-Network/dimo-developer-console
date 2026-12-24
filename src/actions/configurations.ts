'use server';

import { isAxiosError } from 'axios';
import { dimoDevAPIClient } from '@/services/dimoDevAPI';

export interface IConfiguration {
  id: string;
  configuration_name: string;
  configuration: Record<string, unknown>;
}

export interface IConfigurationListItem {
  id: string;
  configuration_name: string;
  entry_state: string;
  /** '' when unset; absent from a console-api older than these fields. */
  redirect_uri?: string;
  /** '' = the workspace default brand; absent from an older console-api. */
  brand_name?: string;
}

export const getConfigurationsByClientId = async ({
  client_id,
}: {
  client_id: string;
}): Promise<IConfigurationListItem[]> => {
  try {
    const client = await dimoDevAPIClient();
    const { data } = await client.get<IConfigurationListItem[] | IConfigurationListItem>(
      `/api/my/configurations?clientId=${encodeURIComponent(client_id)}`,
    );
    return Array.isArray(data) ? data : data ? [data] : [];
  } catch (error) {
    // console-api answers 404 for a license the active team doesn't own. Anything
    // else is a failure to find out, which must not read as "no configurations".
    if (isAxiosError(error) && error.response?.status === 404) return [];
    throw error;
  }
};

export const getConfiguration = async ({
  id,
}: {
  id: string;
}): Promise<IConfiguration> => {
  const client = await dimoDevAPIClient();
  const { data } = await client.get<{ configuration: IConfiguration }>(
    `/api/my/configurations/${encodeURIComponent(id)}`,
  );
  return data.configuration;
};

export const saveConfiguration = async ({
  client_id,
  configuration_name,
  configuration,
}: {
  client_id: string;
  configuration_name: string;
  configuration: Record<string, unknown>;
}): Promise<{ id: string }> => {
  const client = await dimoDevAPIClient();
  const { data } = await client.post(`/api/my/configurations`, {
    client_id,
    configuration_name,
    configuration,
  });

  return { id: data.id };
};

export const updateConfiguration = async ({
  id,
  client_id,
  configuration_name,
  configuration,
}: {
  id: string;
  client_id: string;
  configuration_name: string;
  configuration: Record<string, unknown>;
}) => {
  const client = await dimoDevAPIClient();
  await client.put(`/api/my/configurations/${encodeURIComponent(id)}`, {
    client_id,
    configuration_name,
    configuration,
  });
};

export const deleteConfiguration = async ({ id }: { id: string }) => {
  const client = await dimoDevAPIClient();
  await client.delete(`/api/my/configurations/${encodeURIComponent(id)}`);
};
