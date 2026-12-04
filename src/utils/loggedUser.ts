import { ISubOrganization } from '@/types/wallet';
import { IUser } from '@/types/user';

export class LoggedUser {
  public static instance: LoggedUser | null = null;
  private _user: IUser | null = null;
  private _subOrganization: ISubOrganization | null = null;
  // An account that moved to accounts v2 (it has a DID): the v1 lookup has no
  // sub-organization to give for it, though it has one.
  private _moved = false;

  constructor(
    user: IUser,
    turnkeyData: ISubOrganization | null,
    { moved = false }: { moved?: boolean } = {},
  ) {
    this._user = user;
    this._subOrganization = turnkeyData;
    this._moved = moved;
  }

  set user(user: IUser | null) {
    this._user = user;
  }

  get user(): IUser | null {
    return this._user;
  }

  get hasPersonalData(): boolean {
    return Boolean(this._user?.email && this._user?.name);
  }

  get hasTeam(): boolean {
    return Boolean(this._user?.team);
  }

  get isCompliant(): boolean {
    return this.hasTeam && this.hasPersonalData && this.isGlobalAccountUser;
  }

  get isGlobalAccountUser(): boolean {
    return this._moved || Boolean(this._subOrganization?.subOrganizationId);
  }

  get hasPasskey(): boolean {
    return this._subOrganization?.hasPasskey ?? false;
  }

  get missingFlow(): string {
    let missingFlow = '';
    if (!this.isGlobalAccountUser) missingFlow = 'wallet-creation';
    else if (!this.hasTeam) missingFlow = 'build-for';
    return missingFlow;
  }
}

export default LoggedUser;
