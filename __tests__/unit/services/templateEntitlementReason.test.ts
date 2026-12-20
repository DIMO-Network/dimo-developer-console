/**
 * @jest-environment node
 */
import { resolveEntitlement, type EntitlementArgs } from '@/services/templateEntitlement';
import type { Template } from '@/types/template';

const CALLER = '0x1111111111111111111111111111111111111111';
const OTHER = '0x2222222222222222222222222222222222222222';

const TOYOTA = {
  id: 'toyota_camry_2020',
  manufacturer: { slug: 'toyota', name: 'Toyota', tokenId: 131 },
} as Template;

const args = (
  over: Partial<EntitlementArgs> & { minted?: number | null },
): EntitlementArgs => {
  const { minted = 0, ...rest } = over;
  return {
    caller: CALLER,
    id: 'toyota_camry_2020',
    template: TOYOTA,
    countMintedVehicles:
      minted === null
        ? jest.fn().mockRejectedValue(new Error('down'))
        : jest.fn().mockResolvedValue(minted),
    manufacturerOwner: jest
      .fn()
      .mockResolvedValue({ kind: 'found', owner: OTHER, tokenId: 131 }),
    curators: [],
    ...rest,
  };
};

const down = () => jest.fn().mockRejectedValue(new Error('down'));

// The English reason is what the API answers a refused write with.
describe('the English entitlement reason', () => {
  it.each<[string, Partial<EntitlementArgs> & { minted?: number | null }, string]>([
    [
      'curator',
      { curators: [CALLER], minted: 13 },
      "You're a DIMO curator, so nothing here is locked for you. 13 cars already use it, so publishing changes how all of them are described.",
    ],
    [
      'manufacturer unavailable',
      { manufacturerOwner: down() },
      "We couldn't check who holds the Manufacturer NFT for this make just now. Try again in a moment.",
    ],
    [
      'manufacturer',
      {
        minted: 300_000,
        manufacturerOwner: jest
          .fn()
          .mockResolvedValue({ kind: 'found', owner: CALLER, tokenId: 1310 }),
      },
      'You hold the Toyota Manufacturer NFT (#1310), so this make is yours to edit. 300,000 cars already use it, so publishing changes how all of them are described.',
    ],
    [
      'manufacturer, unknown count',
      {
        minted: null,
        manufacturerOwner: jest
          .fn()
          .mockResolvedValue({ kind: 'found', owner: CALLER, tokenId: 1310 }),
      },
      "You hold the Toyota Manufacturer NFT (#1310), so this make is yours to edit. We couldn't check how many cars use this definition, so assume some are already on the road.",
    ],
    [
      'restricted',
      { minted: 13 },
      "Templates can be published only by DIMO curators and by the holder of this make's Manufacturer NFT. You can view this template, but not publish changes to it.",
    ],
  ])('%s', async (_, over, reason) => {
    expect((await resolveEntitlement(args(over))).reason).toBe(reason);
  });

  it('carries the facts the banner translates', async () => {
    expect((await resolveEntitlement(args({ minted: 2 }))).reasonDetail).toEqual({
      key: 'restricted',
    });
  });
});
