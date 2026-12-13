'use server';

import { dimoDevAPIClient } from '@/services/dimoDevAPI';
import configuration from '@/config';
import { AxiosError } from 'axios';
import { reportUnexpected } from '@/utils/upstreamErrors';

export interface SimulatedVehicle {
  id: string;
  user_id: string;
  token_id: number;
  make: string;
  model: string;
  year: number;
  client_id: string;
  created_at: string;
  updated_at: string;
}

export const getSimulatedVehicles = async ({
  clientId,
}: {
  clientId: string;
}): Promise<SimulatedVehicle[]> => {
  try {
    const client = await dimoDevAPIClient();
    const { data } = await client.get<{ data: SimulatedVehicle[] }>(
      `/api/my/simulated-vehicles?clientId=${clientId}`,
    );
    return data.data;
  } catch (error) {
    reportUnexpected(error);
    return [];
  }
};

export const recordSimulatedVehicle = async ({
  tokenId,
  make,
  model,
  year,
  clientId,
}: {
  tokenId: number;
  make: string;
  model: string;
  year: number;
  clientId: string;
}): Promise<{ success: boolean; data?: SimulatedVehicle; message?: string }> => {
  try {
    const client = await dimoDevAPIClient();
    const { data } = await client.post<{ data: SimulatedVehicle }>(
      `/api/my/simulated-vehicles`,
      {
        token_id: tokenId,
        make,
        model,
        year,
        client_id: clientId,
      },
    );
    return { success: true, data: data.data };
  } catch (error: unknown) {
    const message =
      error instanceof AxiosError
        ? error?.response?.data?.message || error?.message
        : 'Failed to record simulated vehicle';
    console.error('recordSimulatedVehicle error:', { tokenId, message, error });
    return { success: false, message };
  }
};

export const deleteSimulatedVehicle = async ({
  vehicleId,
}: {
  vehicleId: string;
}): Promise<{ success: boolean; message?: string; status?: number }> => {
  try {
    const client = await dimoDevAPIClient();
    await client.delete(`/api/my/simulated-vehicles/${vehicleId}`);
    return { success: true };
  } catch (error: unknown) {
    const status = error instanceof AxiosError ? error?.response?.status : undefined;
    const responseBody = error instanceof AxiosError ? error?.response?.data : undefined;
    const message =
      error instanceof AxiosError
        ? error?.response?.data?.message || error?.message
        : 'Failed to delete simulated vehicle';
    console.error('deleteSimulatedVehicle error:', {
      vehicleId,
      status,
      message,
      responseBody,
    });
    return { success: false, message, status };
  }
};

// Shared secret the simulator checks on register and deregister once its
// WEBHOOK_SECRET is set. Server-only: these actions run on the server.
const simulatorHeaders = (extra: Record<string, string> = {}): Record<string, string> => {
  const secret = process.env.VEHICLE_SIMULATOR_WEBHOOK_SECRET;
  return secret ? { ...extra, 'x-webhook-secret': secret } : extra;
};

// Server actions can be called with any arguments, so check the token ID at
// runtime before it goes into a URL or a request that carries the secret.
const isValidTokenId = (tokenId: unknown): tokenId is number =>
  typeof tokenId === 'number' && Number.isSafeInteger(tokenId) && tokenId > 0;

export const deregisterVehicleFromSimulator = async ({
  tokenId,
}: {
  tokenId: number;
}): Promise<{ token_id: number; status: string }> => {
  if (!isValidTokenId(tokenId)) {
    return { token_id: tokenId, status: 'deregister_failed' };
  }
  try {
    const response = await fetch(
      `${configuration.VEHICLE_SIMULATOR_URL}/api/vehicles/${encodeURIComponent(tokenId)}`,
      { method: 'DELETE', headers: simulatorHeaders() },
    );

    if (!response.ok) {
      const body = await response.text().catch(() => '(unreadable)');
      console.error(
        `Simulator deregister failed: ${response.status} ${response.statusText}`,
        {
          tokenId,
          url: `${configuration.VEHICLE_SIMULATOR_URL}/api/vehicles/${tokenId}`,
          body,
        },
      );
      return { token_id: tokenId, status: 'deregister_failed' };
    }

    return response.json();
  } catch (e) {
    console.error('Simulator deregister error:', e);
    return { token_id: tokenId, status: 'deregister_failed' };
  }
};

export const registerVehicleWithSimulator = async ({
  tokenId,
  ownerWalletAddress,
  make,
  model,
  year,
  routeFile,
}: {
  tokenId: number;
  ownerWalletAddress: string;
  make: string;
  model: string;
  year: number;
  routeFile?: string;
}): Promise<{ token_id: number; status: string }> => {
  if (!isValidTokenId(tokenId)) {
    return { token_id: tokenId, status: 'registration_failed' };
  }
  try {
    const body: Record<string, unknown> = {
      token_id: tokenId,
      owner_wallet_address: ownerWalletAddress,
      device_definition: { make, model, year },
    };
    if (routeFile) body.route_file = routeFile;
    const response = await fetch(
      `${configuration.VEHICLE_SIMULATOR_URL}/api/vehicles/register`,
      {
        method: 'POST',
        headers: simulatorHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(body),
      },
    );

    if (!response.ok) {
      const body = await response.text().catch(() => '(unreadable)');
      console.error(
        `Simulator registration failed: ${response.status} ${response.statusText}`,
        {
          tokenId,
          ownerWalletAddress,
          url: `${configuration.VEHICLE_SIMULATOR_URL}/api/vehicles/register`,
          body,
        },
      );
      return { token_id: tokenId, status: 'registration_failed' };
    }

    return response.json();
  } catch (e) {
    console.error('Simulator registration error:', e);
    return { token_id: tokenId, status: 'registration_failed' };
  }
};
