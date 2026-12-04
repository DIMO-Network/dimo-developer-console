jest.mock('next/headers', () => ({ cookies: jest.fn() }));
jest.mock('jose', () => ({ createRemoteJWKSet: jest.fn(), jwtVerify: jest.fn() }));
jest.mock('@/services/user', () => ({
  existUserByEmailOrAddress: jest.fn(),
  getUserByToken: jest.fn(),
}));
jest.mock('@/services/globalAccount', () => ({
  recoverPasskey: jest.fn(),
}));
import { AxiosError, AxiosHeaders } from 'axios';
import type { TSignedRequest } from '@turnkey/http';
import { getConsoleUser, getUser, saveRecoveredPasskey } from '@/actions/user';
import * as userActions from '@/actions/user';
import { recoverPasskey } from '@/services/globalAccount';
import { existUserByEmailOrAddress, getUserByToken } from '@/services/user';

const onConsole = { existItem: true, role: 'owner', currentWallet: '0x1' };

// The sign-in asks console-api alone; accounts is asked in the browser, on v2.
describe('getConsoleUser', () => {
  it('says whether the console has an account for the email, and its wallet', async () => {
    (existUserByEmailOrAddress as jest.Mock).mockResolvedValue(onConsole);
    await expect(getConsoleUser('dev@x.test')).resolves.toEqual({
      exists: true,
      currentWallet: '0x1',
    });
    expect(existUserByEmailOrAddress).toHaveBeenCalledWith('dev@x.test');
  });

  it('answers no account for someone the console does not know', async () => {
    (existUserByEmailOrAddress as jest.Mock).mockResolvedValue({ existItem: false });
    await expect(getConsoleUser('new@x.test')).resolves.toEqual({
      exists: false,
      currentWallet: null,
    });
  });

  it('takes an email and nothing else', async () => {
    expect(getConsoleUser.length).toBe(1);
    await expect(getConsoleUser({} as unknown as string)).rejects.toThrow();
    expect(existUserByEmailOrAddress).not.toHaveBeenCalled();
  });

  it("no longer has the v1 lookup's actions", () => {
    expect(userActions).not.toHaveProperty('getUserInformation');
    expect(userActions).not.toHaveProperty('createUserGlobalAccount');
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
