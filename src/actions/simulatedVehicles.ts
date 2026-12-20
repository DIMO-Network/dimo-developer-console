'use server';

import { dimoDevAPIClient } from '@/services/dimoDevAPI';
import configuration from '@/config';
import { AxiosError } from 'axios';
import { reportUnexpected } from '@/utils/upstreamErrors';
import { getUserByToken } from '@/services/user';
import { fetchWithTimeout } from '@/utils/fetchWithTimeout';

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
// identity-api's tokenId is a 32-bit integer.
const MAX_TOKEN_ID = 2 ** 31 - 1;

const isValidTokenId = (tokenId: unknown): tokenId is number =>
  typeof tokenId === 'number' &&
  Number.isSafeInteger(tokenId) &&
  tokenId > 0 &&
  tokenId <= MAX_TOKEN_ID;

// The caller's wallet, from the session. console-api fills user.address from
// the signed session JWT's ethereum_address, the wallet that owns the vehicles
// this user mints. Never taken from the client.
const sessionWallet = async (): Promise<string | null> => {
  try {
    const user = await getUserByToken();
    const address = typeof user?.address === 'string' ? user.address.trim() : '';
    return /^0x[0-9a-fA-F]{40}$/.test(address) ? address.toLowerCase() : null;
  } catch {
    return null;
  }
};

// The vehicle's owner, lowercased, or null when identity-api has no such
// vehicle (burned). Throws when identity-api gives no usable answer, so
// "unknown" is never read as "not found".
const vehicleOwner = async (tokenId: number): Promise<string | null> => {
  const response = await fetchWithTimeout(
    configuration.identityApiUrl,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: 'query ($id: Int!) { vehicle(tokenId: $id) { owner } }',
        variables: { id: tokenId },
      }),
      cache: 'no-store',
    },
    { label: 'identity-api' },
  );
  const body = (await response.json()) as {
    data?: { vehicle?: { owner?: unknown } | null } | null;
    errors?: { extensions?: { code?: string } }[];
  };
  const owner = body?.data?.vehicle?.owner;
  if (typeof owner === 'string') return owner.toLowerCase();
  if (body?.errors?.some((e) => e?.extensions?.code === 'NOT_FOUND')) return null;
  throw new Error(`identity-api gave no answer for vehicle ${tokenId}`);
};

// Identity builds its view from chain events, a few seconds behind the chain,
// and registration runs right after the mint. So "no such vehicle" is waited
// out for a bounded time (about 30 seconds) before it counts as an answer.
// Not exported: a 'use server' module may export only async functions.
const OWNER_WAIT = { attempts: 20, intervalMs: 1500 };

const indexedVehicleOwner = async (tokenId: number): Promise<string | null> => {
  for (let attempt = 1; ; attempt++) {
    const owner = await vehicleOwner(tokenId);
    if (owner !== null || attempt >= OWNER_WAIT.attempts) return owner;
    await new Promise((resolve) => setTimeout(resolve, OWNER_WAIT.intervalMs));
  }
};

export const deregisterVehicleFromSimulator = async ({
  tokenId,
}: {
  tokenId: number;
}): Promise<{ token_id: number; status: string }> => {
  if (!isValidTokenId(tokenId)) {
    return { token_id: tokenId, status: 'deregister_failed' };
  }
  // Only the owner may stop a vehicle. A burned vehicle has no owner left, and
  // the console burns before it deregisters, so that case is allowed too.
  const caller = await sessionWallet();
  if (!caller) {
    return { token_id: tokenId, status: 'deregister_failed' };
  }
  try {
    const owner = await vehicleOwner(tokenId);
    if (owner !== null && owner !== caller) {
      console.error('Simulator deregister refused: caller does not own the vehicle', {
        tokenId,
      });
      return { token_id: tokenId, status: 'deregister_failed' };
    }
  } catch (e) {
    console.error('Simulator deregister: ownership check failed', e);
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
  make,
  model,
  year,
  routeFile,
}: {
  tokenId: number;
  make: string;
  model: string;
  year: number;
  routeFile?: string;
}): Promise<{ token_id: number; status: string }> => {
  if (!isValidTokenId(tokenId)) {
    return { token_id: tokenId, status: 'registration_failed' };
  }
  // The simulator only sends while this wallet owns the vehicle on-chain.
  const ownerWalletAddress = await sessionWallet();
  if (!ownerWalletAddress) {
    return { token_id: tokenId, status: 'registration_failed' };
  }
  // Only the owner may register a vehicle. Unlike deregister, a vehicle with no
  // owner (burned, or never indexed) is refused: there is nothing to simulate.
  try {
    const owner = await indexedVehicleOwner(tokenId);
    if (owner !== ownerWalletAddress) {
      console.error('Simulator registration refused: caller does not own the vehicle', {
        tokenId,
        found: owner !== null,
      });
      return { token_id: tokenId, status: 'registration_failed' };
    }
  } catch (e) {
    console.error('Simulator registration: ownership check failed', e);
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
