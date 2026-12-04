jest.mock('next/headers', () => ({ cookies: jest.fn() }));
jest.mock('jose', () => ({ createRemoteJWKSet: jest.fn(), jwtVerify: jest.fn() }));
jest.mock('@/services/user', () => ({
  existUserByEmailOrAddress: jest.fn(),
  getUserByToken: jest.fn(),
}));
jest.mock('@/services/globalAccount', () => ({
  ...jest.requireActual('@/services/globalAccount'),
  getUserSubOrganization: jest.fn(),
  recoverPasskey: jest.fn(),
  createSubOrganization: jest.fn(),
}));
import { AxiosError, AxiosHeaders } from 'axios';
import type { TSignedRequest } from '@turnkey/http';
import {
  createUserGlobalAccount,
  getUser,
  getUserInformation,
  saveRecoveredPasskey,
} from '@/actions/user';
import {
  createSubOrganization,
  getUserSubOrganization,
  recoverPasskey,
} from '@/services/globalAccount';
import { existUserByEmailOrAddress, getUserByToken } from '@/services/user';

const onConsole = { existItem: true, role: 'owner', currentWallet: '0x1' };

// accounts' answer to a v1 request, as axios throws it.
const accountsAnswered = (status: number, data: unknown) =>
  new AxiosError(
    `Request failed with status code ${status}`,
    'ERR_BAD_REQUEST',
    { headers: new AxiosHeaders() },
    {},
    {
      status,
      statusText: '',
      headers: {},
      config: { headers: new AxiosHeaders() },
      data,
    },
  );

describe('createUserGlobalAccount', () => {
  const request = { email: 'dev@x.test', deployAccount: true };

  it('creates the global account, as before', async () => {
    (createSubOrganization as jest.Mock).mockResolvedValue({
      subOrganizationId: 'org-1',
    });

    await expect(createUserGlobalAccount(request)).resolves.toEqual({
      subOrganizationId: 'org-1',
    });
    expect(createSubOrganization).toHaveBeenCalledWith(request);
  });

  // The email's account moved to accounts v2 (it has a DID). Said as a value:
  // what a Server Action throws reaches the browser without its message.
  it('says the account moved when accounts refuses it for having a DID', async () => {
    (createSubOrganization as jest.Mock).mockRejectedValue(
      accountsAnswered(400, { error: 'account has a DID: use /api/v2' }),
    );

    await expect(createUserGlobalAccount(request)).resolves.toEqual({
      accountMoved: true,
    });
  });

  it('throws any other refusal, as before', async () => {
    const exists = accountsAnswered(400, { error: 'User already exists' });
    (createSubOrganization as jest.Mock).mockRejectedValue(exists);

    await expect(createUserGlobalAccount(request)).rejects.toBe(exists);
  });
});

describe('getUserInformation', () => {
  // Older than global accounts. Destructuring the missing organization threw, so
  // sign-in could only ever answer "Something went wrong".
  it('says a console account has no global account', async () => {
    (existUserByEmailOrAddress as jest.Mock).mockResolvedValue(onConsole);
    (getUserSubOrganization as jest.Mock).mockResolvedValue(null);

    await expect(getUserInformation('dev@x.test')).resolves.toMatchObject({
      existsOnGlobalAccount: false,
      existsOnDevConsole: true,
    });
  });

  it('answers null for someone unknown to both', async () => {
    (existUserByEmailOrAddress as jest.Mock).mockResolvedValue({ existItem: false });
    (getUserSubOrganization as jest.Mock).mockResolvedValue(null);

    await expect(getUserInformation('new@x.test')).resolves.toBeNull();
  });

  it('returns the account when both exist', async () => {
    (existUserByEmailOrAddress as jest.Mock).mockResolvedValue(onConsole);
    (getUserSubOrganization as jest.Mock).mockResolvedValue({
      hasPasskey: true,
      subOrganizationId: 'org-1',
    });

    await expect(getUserInformation('dev@x.test')).resolves.toMatchObject({
      existsOnDevConsole: true,
      subOrganizationId: 'org-1',
    });
  });
});

describe('getUser', () => {
  it('answers null when the lookup fails', async () => {
    (getUserByToken as jest.Mock).mockRejectedValue(new Error('401'));

    await expect(getUser()).resolves.toBeNull();
  });
});

describe('saveRecoveredPasskey', () => {
  const signed = (type: string): TSignedRequest => ({
    body: JSON.stringify({ type }),
    stamp: { stampHeaderName: 'X-Stamp', stampHeaderValue: 'stamp' },
    url: 'https://api.turnkey.com/public/v1/submit/x',
  });
  const recovery = {
    email: 'dev@x.test',
    signedCreateAuthenticatorsRequest: signed('ACTIVITY_TYPE_CREATE_AUTHENTICATORS_V2'),
    signedAuthenticatorRemoval: signed('ACTIVITY_TYPE_DELETE_AUTHENTICATORS'),
  };

  it('hands the new passkey and the removal of the old ones to accounts', async () => {
    (recoverPasskey as jest.Mock).mockResolvedValue(undefined);

    await expect(saveRecoveredPasskey(recovery)).resolves.toBe(true);
    expect(recoverPasskey).toHaveBeenCalledWith(recovery);
  });

  it('hands on no removal for an account that had no passkeys', async () => {
    (recoverPasskey as jest.Mock).mockResolvedValue(undefined);
    const withoutRemoval = { ...recovery, signedAuthenticatorRemoval: null };

    await expect(saveRecoveredPasskey(withoutRemoval)).resolves.toBe(true);
    expect(recoverPasskey).toHaveBeenCalledWith(withoutRemoval);
  });

  // Next logs what a Server Action throws, every field of it.
  it('throws without the request it sent: the email and the stamps', async () => {
    const refused = new AxiosError(
      'Request failed with status code 400',
      'ERR_BAD_REQUEST',
      { headers: new AxiosHeaders(), data: JSON.stringify(recovery) },
      { body: JSON.stringify(recovery) },
      {
        status: 400,
        statusText: '',
        headers: {},
        config: { headers: new AxiosHeaders(), data: JSON.stringify(recovery) },
        data: {},
      },
    );
    (recoverPasskey as jest.Mock).mockRejectedValue(refused);

    await expect(saveRecoveredPasskey(recovery)).rejects.toBe(refused);
    expect(JSON.stringify(refused.toJSON())).not.toContain('dev@x.test');
    expect(refused.config?.data).toBeUndefined();
    expect(refused.response?.config?.data).toBeUndefined();
    expect(refused.request).toBeUndefined();
  });
});
