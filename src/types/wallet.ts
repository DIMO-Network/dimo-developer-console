export interface ICreateGlobalAccountRequest {
  email: string;
  encodedChallenge: string;
  attestation: IPasskeyAttestation;
  deployAccount: boolean;
}

export interface IPasskeyAttestation {
  credentialId: string;
  clientDataJson: string;
  attestationObject: string;
  transports: (
    | 'AUTHENTICATOR_TRANSPORT_BLE'
    | 'AUTHENTICATOR_TRANSPORT_INTERNAL'
    | 'AUTHENTICATOR_TRANSPORT_NFC'
    | 'AUTHENTICATOR_TRANSPORT_USB'
    | 'AUTHENTICATOR_TRANSPORT_HYBRID'
  )[];
}

export interface IEmailAuth {
  email: string;
  targetPublicKey: string;
  magicLink: string;
}

export interface ISubOrganization {
  email: string;
  subOrganizationId: string;
  emailVerified: boolean;
  // Optional because the Global Account API does not return them. A live
  // GET /api/account/<email> answers 200 with exactly
  // {subOrganizationId, isDeployed, hasPasskey, hasPhone, emailVerified,
  //  providedSignerAddress, authenticators}. Declaring these required made the
  // compiler vouch for fields that are never on the wire, which is how
  // resolveCaller came to read `smartContractAddress` off this response and
  // 401 every template request. Console's real address comes from
  // GlobalAccountProvider, which derives it client-side as
  // `kernelAccount.address`; it has never come from here.
  walletAddress?: `0x${string}`;
  smartContractAddress?: `0x${string}`;
  hasPasskey: boolean;
}

export interface IWallet {
  address: `0x${string}`;
  success: boolean;
  reason?: string;
}

export interface IDcxPurchaseTransaction {
  destinationAddress: `0x${string}`;
  usdAmount: number;
  dcxAmount: bigint;
  requiredDimoAmount: bigint;
  currency: string;
  transactionHash: string;
}

export interface IGlobalAccountSession {
  email: string;
  role: string;
  subOrganizationId: string;
  token: string;
  expiry: number;
  // Only for an account that moved to accounts v2 (it has a DID), from its code
  // sign-in: the v1 lookup, which answers these for every other account,
  // answers "no account" for it.
  did?: string;
  hasPasskey?: boolean;
}

export interface Log {
  topics?: `0x${string}`[];
}

export interface IKernelOperationStatus {
  success: boolean;
  reason?: string;
  logs?: Log[];
}

export interface ICoinMarketTokenResponse {
  data: {
    DIMO: ICryptoQuote[];
    POL: ICryptoQuote[];
    WMATIC: ICryptoQuote[];
  };
}

export interface ICryptoQuote {
  quote: {
    USD: {
      price: number;
    };
  };
}

export interface ITokenBalance {
  dimo: boolean;
  dlcAllowance: boolean;
  dcx: boolean;
  dcxAllowance: boolean;
}

export interface IDesiredTokenAmount {
  licensePrice: number;
  dimoCost: number;
  dimo: bigint;
  dcx: bigint;
}

export interface PaymentSACD {
  specVersion: string;
  time: string;
  type: string;
  data: {
    grantor: {
      address: `0x${string}`;
      name: string;
      additionalInfo: {
        [k: string]: unknown;
      };
    };
    grantee: {
      address: `0x${string}`;
      name: string;
      additionalInfo: {
        [k: string]: unknown;
      };
    };
    effectiveAt: string;
    expiresAt: string;
    additionalDates: {
      [key: string]: unknown;
    };
    agreements: {
      type: string;
      asset: string;
      payment: {
        amount: string;
        recurrence: 'monthly' | 'one-time';
        terms: {
          initialPayment: string;
          paymentMethod: string;
        };
      };
      purpose: string;
      attachments: {
        name: string;
        description: string;
        contentType: string;
        uri: string;
      }[];
      extensions: {
        invoicing: {
          invoiceFrequency: string;
          invoiceRecipient: string;
        };
      };
    }[];
  };
  signature: `0x${string}`;
}

export interface VehiclePermissionSACD {
  specVersion: '1.0';
  time: string;
  type: 'dimo.sacd';
  dataversion: string;
  data: {
    grantor: { address: `0x${string}` };
    grantee: { address: `0x${string}` };
    effectiveAt: string;
    expiresAt: string;
    additionalDates: Record<string, unknown>;
    agreements: [
      {
        type: 'permission';
        asset: string;
        permissions: { name: string }[];
        attachments: {
          name: string;
          description: string;
          contentType: string;
          url: string;
        }[];
        extensions: Record<string, unknown>;
      },
    ];
  };
  signature: `0x${string}`;
}

export interface ICreditUsage {
  fromDate: string;
  toDate: string;
  licenseId: string;
  numOfAssets: number;
  numOfCreditsGrantsPurchased: number;
  numOfCreditsUsed: number;
}
