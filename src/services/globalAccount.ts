import { ISubOrganization, ICreateGlobalAccountRequest } from '@/types/wallet';
import { TSignedRequest } from '@turnkey/http';
import axios, { AxiosError } from 'axios';

const globalAccountClient = axios.create({
  baseURL: process.env.NEXT_PUBLIC_GA_API!,
  timeout: 5 * 60 * 1000,
});

// accounts' answer (400, with this message) to a v1 write for an account that
// moved to accounts v2 (it has a DID). The v1 lookups answer "no account" for
// such an account, so a v1 write refused with this is how the console learns
// that an email it couldn't find has an account.
export const ACCOUNT_HAS_DID = 'account has a DID: use /api/v2';

export const isAccountHasDid = (error: unknown): boolean =>
  error instanceof AxiosError &&
  error.response?.status === 400 &&
  (error.response.data as { error?: unknown } | undefined)?.error === ACCOUNT_HAS_DID;

export const getUserSubOrganization = async (
  email: string,
  options: { timeout?: number } = {},
): Promise<ISubOrganization | null> => {
  try {
    const { data } = await globalAccountClient.get<ISubOrganization>(
      `/api/account/${encodeURIComponent(email)}`,
      options,
    );
    return { ...data, email: email };
  } catch (error) {
    if (error instanceof AxiosError) {
      if (error.response?.status === 404) {
        // Not the error itself: its request URL holds the email.
        console.error('User not found');
        return null;
      }
    }
    throw error;
  }
};

export const createSubOrganization = async (
  walletInfo: Partial<ICreateGlobalAccountRequest>,
): Promise<ISubOrganization> => {
  const { data } = await globalAccountClient.post<ISubOrganization>(
    '/api/account',
    walletInfo,
    {
      headers: {
        'Content-Type': 'application/json',
      },
    },
  );
  return data;
};

// Recovery with a code session: the new passkey (CREATE_AUTHENTICATORS_V2) and
// the removal of the old ones (DELETE_AUTHENTICATORS), both stamped by the
// session the emailed code opened. accounts checks both are for this email's
// own Turnkey user, forwards them and records the new passkey. The removal is
// null for an account with no passkeys: accounts refuses an empty one.
export const recoverPasskey = async ({
  email,
  signedCreateAuthenticatorsRequest,
  signedAuthenticatorRemoval,
}: {
  email: string;
  signedCreateAuthenticatorsRequest: TSignedRequest;
  signedAuthenticatorRemoval: TSignedRequest | null;
}): Promise<void> => {
  await globalAccountClient.put(
    `/api/account/recovery`,
    {
      email,
      signedCreateAuthenticatorsRequest,
      signedAuthenticatorRemoval,
    },
    {
      headers: {
        'Content-Type': 'application/json',
      },
    },
  );
};
