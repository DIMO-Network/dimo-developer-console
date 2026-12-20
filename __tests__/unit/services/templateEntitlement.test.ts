/**
 * @jest-environment node
 */
import {
  IdentityError,
  countMintedVehicles,
  hardwareTemplateIdChanged,
  manufacturerOwner,
  resolveEntitlement,
} from '@/services/templateEntitlement';
import type { Template } from '@/types/template';

const CALLER = '0x1111111111111111111111111111111111111111';
const OTHER = '0x2222222222222222222222222222222222222222';
const CURATOR = '0x3333333333333333333333333333333333333333';

const template = (over: Partial<Template> = {}) =>
  ({
    id: 'toyota_camry_2020',
    deviceType: 'vehicle',
    manufacturer: { slug: 'toyota', name: 'Toyota', tokenId: 131 },
    model: 'Camry',
    year: 2020,
    attributes: {},
    trims: [{ name: 'LE', attributes: {} }],
    version: 3,
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
    ...over,
  }) as Template;

const deps = (minted: number, owner: string | null) => ({
  id: 'toyota_camry_2020',
  countMintedVehicles: jest.fn().mockResolvedValue(minted),
  manufacturerOwner: jest
    .fn()
    .mockResolvedValue(
      owner ? { kind: 'found', owner, tokenId: 131 } : { kind: 'absent' },
    ),
  curators: [CURATOR],
});

describe('resolveEntitlement', () => {
  it('leaves a caller who is neither a curator nor the NFT holder read only', async () => {
    const e = await resolveEntitlement({
      caller: CALLER,
      template: template({ author: OTHER }),
      ...deps(13, OTHER),
    });
    expect(e).toMatchObject({
      kind: 'restricted',
      canPublish: false,
      canSetHardwareTemplateId: false,
      mintedVehicles: 13,
    });
    expect(e.reason).toMatch(/curators/);
    expect(e.reason).toMatch(/Manufacturer NFT/);
  });

  it('leaves the same caller read only on a template that does not exist yet', async () => {
    const e = await resolveEntitlement({
      caller: CALLER,
      template: null,
      ...deps(0, OTHER),
    });
    expect(e).toMatchObject({ kind: 'restricted', canPublish: false });
  });

  it('leaves the same caller read only when no manufacturer is minted for the make', async () => {
    const e = await resolveEntitlement({
      caller: CALLER,
      template: template(),
      ...deps(0, null),
    });
    expect(e).toMatchObject({ kind: 'restricted', canPublish: false });
  });

  it('does not let a caller who authored the template back in on that alone', async () => {
    const e = await resolveEntitlement({
      caller: CALLER,
      template: template({ author: CALLER }),
      ...deps(0, OTHER),
    });
    expect(e).toMatchObject({ kind: 'restricted', canPublish: false });
  });

  it('refuses a session carrying no on-chain address', async () => {
    // eq() is false for null, so neither curator nor manufacturer can match.
    const e = await resolveEntitlement({
      caller: null,
      template: template(),
      ...deps(0, OTHER),
    });
    expect(e).toMatchObject({ kind: 'restricted', canPublish: false });
  });

  it('lets the Manufacturer NFT holder edit, however many cars use the row', async () => {
    const e = await resolveEntitlement({
      caller: CALLER,
      template: template({ author: OTHER }),
      ...deps(4212, CALLER.toUpperCase()),
    });
    expect(e).toMatchObject({
      kind: 'manufacturer',
      canPublish: true,
      canSetHardwareTemplateId: false,
      mintedVehicles: 4212,
    });
    expect(e.reason).toContain('4,212 cars already use it');
  });

  it('counts one vehicle in the singular', async () => {
    const e = await resolveEntitlement({
      caller: CALLER,
      template: template(),
      ...deps(1, CALLER),
    });
    expect(e.reason).toContain('One car already uses it');
  });

  it('gives a curator publish rights and the only hardwareTemplateId rights', async () => {
    const d = deps(4212, OTHER);
    const e = await resolveEntitlement({
      caller: CURATOR,
      template: template({ author: OTHER }),
      ...d,
    });
    expect(e).toMatchObject({
      kind: 'curator',
      canPublish: true,
      canSetHardwareTemplateId: true,
    });
    // A curator is a curator whatever identity says about the make, so the
    // round trip is not made.
    expect(d.manufacturerOwner).not.toHaveBeenCalled();
  });

  it('publishes on an unreadable vehicle count, and says the count is unknown', async () => {
    const e = await resolveEntitlement({
      caller: CALLER,
      template: template({ author: OTHER }),
      ...deps(0, CALLER),
      countMintedVehicles: jest
        .fn()
        .mockRejectedValue(new IdentityError('identity-api: upstream timeout')),
    });
    expect(e).toMatchObject({
      kind: 'manufacturer',
      canPublish: true,
      mintedVehicles: null,
    });
    expect(e.reason).toMatch(/couldn't check how many cars/i);
  });

  it('fails closed when the NFT holder cannot be looked up', async () => {
    const e = await resolveEntitlement({
      caller: CALLER,
      template: template({ author: OTHER }),
      ...deps(4212, CALLER),
      manufacturerOwner: jest
        .fn()
        .mockRejectedValue(new IdentityError('identity-api: upstream timeout')),
    });
    expect(e).toMatchObject({
      kind: 'unavailable',
      canPublish: false,
      canSetHardwareTemplateId: false,
      mintedVehicles: 4212,
    });
    expect(e.reason).toMatch(/try again in a moment/i);
  });

  describe('a definition whose template has not been imported', () => {
    it('counts the vehicles of the DEFINITION, not of the absent document', async () => {
      const d = deps(300_000, CALLER);
      const e = await resolveEntitlement({ caller: CALLER, template: null, ...d });
      expect(d.countMintedVehicles).toHaveBeenCalledWith('toyota_camry_2020');
      expect(e).toMatchObject({ kind: 'manufacturer', canPublish: true });
      expect(e.reason).toContain('300,000');
    });

    it('reads the make slug off the id for the NFT holder', async () => {
      // There is no stored manufacturer to read the slug from, and the worker
      // requires manufacturer.slug to equal the make segment of the id, so the
      // id is as authoritative a source as the document would have been.
      const d = { ...deps(0, CALLER), id: 'ineos_grenadier_2024' };
      const e = await resolveEntitlement({ caller: CALLER, template: null, ...d });
      expect(d.manufacturerOwner).toHaveBeenCalledWith('ineos');
      expect(e).toMatchObject({ kind: 'manufacturer', canPublish: true });
    });
  });

  it('never grants hardwareTemplateId rights to a non-curator, at any tier', async () => {
    for (const owner of [CALLER, OTHER]) {
      for (const t of [null, template({ author: CALLER })]) {
        const e = await resolveEntitlement({
          caller: CALLER,
          template: t,
          ...deps(0, owner),
        });
        expect(e.canSetHardwareTemplateId).toBe(false);
      }
    }
  });
});

describe('hardwareTemplateIdChanged', () => {
  const trim = (name: string, hardwareTemplateId?: string) => ({
    name,
    ...(hardwareTemplateId ? { hardwareTemplateId } : {}),
    attributes: {},
  });
  const stored = template({
    hardwareTemplateId: '130',
    trims: [trim('LE', '130'), trim('XLE')],
  });
  const submit = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    hardwareTemplateId: '130',
    trims: [trim('LE', '130'), trim('XLE')],
    ...over,
  });

  it('is quiet when nothing moved', () => {
    expect(hardwareTemplateIdChanged(submit(), stored)).toBe(false);
  });

  it('sees a top-level change', () => {
    expect(hardwareTemplateIdChanged(submit({ hardwareTemplateId: '999' }), stored)).toBe(
      true,
    );
    expect(
      hardwareTemplateIdChanged(submit({ hardwareTemplateId: undefined }), stored),
    ).toBe(true);
  });

  it('sees a per-trim change under an unchanged top-level value', () => {
    expect(
      hardwareTemplateIdChanged(
        submit({ trims: [trim('LE', '999'), trim('XLE')] }),
        stored,
      ),
    ).toBe(true);
  });

  it('sees a value arriving on a trim the stored template does not carry one for', () => {
    expect(
      hardwareTemplateIdChanged(
        submit({ trims: [trim('LE', '130'), trim('XLE', '130')] }),
        stored,
      ),
    ).toBe(true);
    expect(
      hardwareTemplateIdChanged(
        submit({ trims: [trim('LE', '130'), trim('XLE'), trim('SE', '130')] }),
        stored,
      ),
    ).toBe(true);
  });

  it('sees a stored per-trim value going away, whether the field or the whole trim goes', () => {
    expect(
      hardwareTemplateIdChanged(submit({ trims: [trim('LE'), trim('XLE')] }), stored),
    ).toBe(true);
    expect(hardwareTemplateIdChanged(submit({ trims: [trim('XLE')] }), stored)).toBe(
      true,
    );
    // A rename is a removal plus an arrival: the value now sits on a trim the
    // stored template never had.
    expect(
      hardwareTemplateIdChanged(
        submit({ trims: [trim('LE Hybrid', '130'), trim('XLE')] }),
        stored,
      ),
    ).toBe(true);
  });

  it('ignores trims that come, go or are renamed without one', () => {
    expect(
      hardwareTemplateIdChanged(
        submit({ trims: [trim('LE', '130'), trim('SE'), trim('TRD')] }),
        stored,
      ),
    ).toBe(false);
    expect(
      hardwareTemplateIdChanged(submit({ trims: [trim('LE', '130')] }), stored),
    ).toBe(false);
  });

  it('does not let a duplicated trim name hide a change', () => {
    expect(
      hardwareTemplateIdChanged(
        submit({ trims: [trim('LE', '999'), trim('LE', '130'), trim('XLE')] }),
        stored,
      ),
    ).toBe(true);
  });

  it('treats any value as a change against a template that does not exist yet', () => {
    expect(hardwareTemplateIdChanged({ trims: [trim('LE')] }, null)).toBe(false);
    expect(
      hardwareTemplateIdChanged({ hardwareTemplateId: '130', trims: [trim('LE')] }, null),
    ).toBe(true);
    expect(hardwareTemplateIdChanged({ trims: [trim('LE', '130')] }, null)).toBe(true);
  });

  it('leaves a malformed trims field to the worker rather than crashing on it', () => {
    const bare = template({ trims: [trim('LE')] });
    expect(hardwareTemplateIdChanged({ trims: 'nope' }, bare)).toBe(false);
    expect(hardwareTemplateIdChanged({ trims: [null, 'LE', 7] }, bare)).toBe(false);
    // ...unless a stored value would silently vanish behind it.
    expect(hardwareTemplateIdChanged({ trims: 'nope' }, stored)).toBe(true);
  });
});

describe('countMintedVehicles', () => {
  const reply = (status: number, body: unknown) => {
    const impl = jest.fn().mockResolvedValue({
      ok: status < 400,
      status,
      json: async () => body,
    });
    global.fetch = impl as unknown as typeof fetch;
  };

  it('returns the count identity reports', async () => {
    reply(200, { data: { vehicles: { totalCount: 4212 } } });
    expect(await countMintedVehicles('toyota_camry_2020')).toBe(4212);
  });

  it('throws on a GraphQL error rather than reading it as zero vehicles', async () => {
    reply(200, { errors: [{ message: 'upstream timeout' }], data: null });
    await expect(countMintedVehicles('toyota_camry_2020')).rejects.toThrow(IdentityError);
    await expect(countMintedVehicles('toyota_camry_2020')).rejects.toThrow(
      'upstream timeout',
    );
  });

  it('throws when the response is not ok', async () => {
    reply(500, {});
    await expect(countMintedVehicles('toyota_camry_2020')).rejects.toThrow(IdentityError);
  });

  it('throws when data is missing, with or without errors', async () => {
    reply(200, { data: null });
    await expect(countMintedVehicles('toyota_camry_2020')).rejects.toThrow(IdentityError);
    reply(200, {});
    await expect(countMintedVehicles('toyota_camry_2020')).rejects.toThrow(IdentityError);
  });

  it('throws when the count is not a number', async () => {
    reply(200, { data: { vehicles: null } });
    await expect(countMintedVehicles('toyota_camry_2020')).rejects.toThrow(IdentityError);
  });
});

describe('manufacturerOwner', () => {
  const reply = (status: number, body: unknown) => {
    const impl = jest.fn().mockResolvedValue({
      ok: status < 400,
      status,
      json: async () => body,
    });
    global.fetch = impl as unknown as typeof fetch;
  };

  // The contract this relies on, from identity-r2 ca4c4c3 and its
  // graph/schema/manufacturer.graphqls: `manufacturer(by: ManufacturerBy!):
  // Manufacturer` is NULLABLE, so a make nobody has minted is a normal answer --
  // HTTP 200, NO `errors` entry, and the `manufacturer` key present and null,
  // for every selector. A real failure carries an errors entry, whose message is
  // "Internal error" and never a driver string. So the two are told apart by the
  // PRESENCE of an errors entry, never by its text. Everything that is not the
  // absent shape fails closed: an absent key is a partial answer, not a denial.
  it('reads an explicit null manufacturer as "no such manufacturer"', async () => {
    reply(200, { data: { manufacturer: null } });
    expect(await manufacturerOwner('nosuchmake')).toEqual({ kind: 'absent' });
  });

  it('reads a manufacturer as the holder and the token id', async () => {
    reply(200, { data: { manufacturer: { owner: CALLER, tokenId: 131 } } });
    expect(await manufacturerOwner('toyota')).toEqual({
      kind: 'found',
      owner: CALLER,
      tokenId: 131,
    });
  });

  it('throws rather than reading a GraphQL error as an absent manufacturer', async () => {
    // A real outage reports errors. Treating that as absent would tell a
    // manufacturer their own make is not registered.
    reply(200, { errors: [{ message: 'Internal error' }], data: null });
    await expect(manufacturerOwner('toyota')).rejects.toThrow(IdentityError);
  });

  it('throws when the answer carries no manufacturer key at all', async () => {
    // `data.manufacturer ?? null` cannot tell this from an explicit null, and
    // the difference is a 422 naming the curator's make against a 503 telling
    // them to retry.
    reply(200, { data: {} });
    await expect(manufacturerOwner('toyota')).rejects.toThrow(IdentityError);
  });

  it('throws when the manufacturer it gets back is not one it can use', async () => {
    reply(200, { data: { manufacturer: { owner: CALLER } } });
    await expect(manufacturerOwner('toyota')).rejects.toThrow(IdentityError);
  });

  it('throws when the response is not ok', async () => {
    reply(503, {});
    await expect(manufacturerOwner('toyota')).rejects.toThrow(IdentityError);
  });
});
