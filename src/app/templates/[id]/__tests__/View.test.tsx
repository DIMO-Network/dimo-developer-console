import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import camry from '@/utils/__fixtures__/toyota_camry_2020.json';
import { vehicleVocab } from '@/utils/__fixtures__/vehicleVocab';
import { TemplateEditorView } from '../components/View';
import type { Template } from '@/types/template';
import type { Entitlement } from '@/services/templateEntitlement';

const t = camry as unknown as Template;

const publish = jest.fn();
const refetch = jest.fn();
const recheck = jest.fn();
let publishPending = false;

// A mutable bundle rather than a second module mock: the read-only branch is a
// different entitlement, not a different module, and the component must derive
// it from the data it is given.
let bundle: {
  template: Template;
  vocabulary: typeof vehicleVocab;
  entitlement: {
    kind: string;
    canPublish: boolean;
    canSetHardwareTemplateId: boolean;
    mintedVehicles: number;
    reason: string;
    reasonDetail: Entitlement['reasonDetail'];
  };
};

jest.mock('@/hooks/queries/useTemplate', () => ({
  useTemplate: () => ({ data: bundle, isLoading: false, error: null, refetch }),
  usePublishTemplate: () => ({ mutateAsync: publish, isPending: publishPending }),
  useRecheckTemplate: () => recheck,
}));

const authorBundle = (): typeof bundle => ({
  template: t,
  vocabulary: vehicleVocab,
  entitlement: {
    kind: 'licensed',
    canPublish: true,
    canSetHardwareTemplateId: false,
    mintedVehicles: 0,
    reason:
      "You hold DIMO developer license #472, DEMO App, and that's all it takes to publish changes here. No cars use it yet.",
    reasonDetail: { key: 'licensed', via: 'owner', tokenId: 472, alias: 'DEMO App' },
  },
});

/** Publish is disabled until the draft differs from what was loaded. */
const edit = () => {
  const input = within(screen.getByTestId('cell-mpg_city-0')).getByRole('textbox');
  fireEvent.change(input, { target: { value: '27' } });
  fireEvent.blur(input);
};

describe('TemplateEditorView', () => {
  beforeEach(() => {
    bundle = authorBundle();
    publish.mockReset().mockResolvedValue({ ...t, version: t.version + 1 });
    refetch.mockReset();
    recheck.mockReset();
    publishPending = false;
  });

  it('shows the current version and the author of the version it loaded', () => {
    render(<TemplateEditorView id={t.id} />);
    const id = screen.getByText(t.id, { selector: '.font-mono' });
    expect(id.parentElement).toHaveTextContent(
      `${t.id} · v${t.version} · last published by ${t.author}`,
    );
  });

  it('leaves the author out when the template has none', () => {
    bundle = { ...authorBundle(), template: { ...t, author: undefined } };
    render(<TemplateEditorView id={t.id} />);
    const id = screen.getByText(t.id, { selector: '.font-mono' });
    expect(id.parentElement?.textContent).toBe(`${t.id} · v${t.version}`);
  });

  it('leaves publish disabled until something actually changed', () => {
    render(<TemplateEditorView id={t.id} />);
    expect(screen.getByRole('button', { name: /^publish/i })).toBeDisabled();
    edit();
    expect(screen.getByRole('button', { name: /^publish/i })).toBeEnabled();
  });

  it('refuses to publish while the draft would fail the worker, and names the fault', async () => {
    render(<TemplateEditorView id={t.id} />);
    fireEvent.click(screen.getByRole('button', { name: /add trim/i }));
    expect(await screen.findByText(/selectors are required/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^publish/i })).toBeDisabled();
    expect(publish).not.toHaveBeenCalled();
  });

  it('sends the version it loaded as the precondition, and never the payload server fields', async () => {
    render(<TemplateEditorView id={t.id} />);
    edit();
    fireEvent.click(screen.getByRole('button', { name: /^publish/i }));
    await waitFor(() => expect(publish).toHaveBeenCalled());
    const { payload, version } = publish.mock.calls[0][0];
    expect(version).toBe(t.version);
    expect(payload.version).toBeUndefined();
    expect(payload.author).toBeUndefined();
    expect(payload.createdAt).toBeUndefined();
  });

  it('surfaces the worker validation errors verbatim', async () => {
    publish.mockRejectedValue({
      status: 422,
      errors: ['trim LE: "mpg_city" above maximum 200'],
    });
    render(<TemplateEditorView id={t.id} />);
    edit();
    fireEvent.click(screen.getByRole('button', { name: /^publish/i }));
    expect(
      await screen.findByText('trim LE: "mpg_city" above maximum 200'),
    ).toBeInTheDocument();
  });

  it('explains a conflict instead of retrying over the top of it', async () => {
    publish.mockRejectedValue({ status: 409, conflict: { expected: 10, actual: 12 } });
    render(<TemplateEditorView id={t.id} />);
    edit();
    fireEvent.click(screen.getByRole('button', { name: /^publish/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('version 12');
    expect(screen.getByRole('button', { name: /reload/i })).toBeInTheDocument();
    expect(publish).toHaveBeenCalledTimes(1);
  });

  // A newer version can also arrive on its own: coming back to the page shows
  // the cached template and refetches it (staleTime 0), and a reconnect
  // refetches too. The draft was seeded from what was on screen first.
  const newerVersion = () =>
    ({
      ...t,
      version: t.version + 2,
      trims: t.trims.map((trim, i) =>
        i === 0 ? { ...trim, attributes: { ...trim.attributes, mpg_highway: 41 } } : trim,
      ),
    }) as Template;
  const highway = () =>
    within(screen.getByTestId('cell-mpg_highway-0')).getByRole('textbox');

  it('follows a newer version that lands while nothing is edited, and publishes on top of it', async () => {
    const newer = newerVersion();
    const { rerender } = render(<TemplateEditorView id={t.id} />);

    bundle = { ...authorBundle(), template: newer };
    rerender(<TemplateEditorView id={t.id} />);

    // The version on the page and the body under it are the same document.
    expect(screen.getByText(new RegExp(`v${t.version + 2}`))).toBeInTheDocument();
    expect(highway()).toHaveValue('41');
    expect(screen.getByRole('button', { name: /^publish/i })).toBeDisabled();

    publish.mockResolvedValue({ ...newer, version: newer.version + 1 });
    edit();
    fireEvent.click(screen.getByRole('button', { name: /^publish/i }));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    const { payload, version } = publish.mock.calls[0][0];
    expect(version).toBe(t.version + 2);
    expect(payload.trims[0].attributes.mpg_highway).toBe(41);
  });

  it('keeps edits made before a newer version lands, and publishes them against the version they were made on', async () => {
    const { rerender } = render(<TemplateEditorView id={t.id} />);
    edit();

    bundle = { ...authorBundle(), template: newerVersion() };
    rerender(<TemplateEditorView id={t.id} />);

    // The user's edit is still there, still on the version it was made on.
    expect(
      within(screen.getByTestId('cell-mpg_city-0')).getByRole('textbox'),
    ).toHaveValue('27');
    expect(screen.getByText(new RegExp(`v${t.version}\\b`))).toBeInTheDocument();

    // So Publish asks for the old version, and the worker answers 409 rather
    // than letting this body overwrite the newer one.
    fireEvent.click(screen.getByRole('button', { name: /^publish/i }));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    const { payload, version } = publish.mock.calls[0][0];
    expect(version).toBe(t.version);
    expect(payload.trims[0].attributes.mpg_highway).toBe(
      t.trims[0].attributes.mpg_highway,
    );
  });

  it('never swaps the version under a cell being typed in', async () => {
    const { rerender } = render(<TemplateEditorView id={t.id} />);
    const city = within(screen.getByTestId('cell-mpg_city-0')).getByRole('textbox');
    act(() => city.focus());
    // Typed, not yet committed: the cell holds it until focus leaves.
    fireEvent.change(city, { target: { value: '31' } });

    bundle = { ...authorBundle(), template: newerVersion() };
    rerender(<TemplateEditorView id={t.id} />);

    // Same input, same focus, same text, same version.
    expect(document.activeElement).toBe(city);
    expect(city).toHaveValue('31');
    expect(highway()).toHaveValue(String(t.trims[0].attributes.mpg_highway));
    expect(screen.getByText(new RegExp(`v${t.version}\\b`))).toBeInTheDocument();
    // Saying what loading it would cost, though nothing reads as edited yet.
    expect(
      screen.getByText(
        `Version ${t.version + 2} was published while you had version ${t.version} open. Loading it discards any changes you haven't published.`,
      ),
    ).toBeInTheDocument();

    // Leaving the cell commits the edit, so the draft stays on its version and
    // Publish asks for it: a conflict, not an overwrite.
    act(() => city.blur());
    expect(screen.getByText(new RegExp(`v${t.version}\\b`))).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: `Load version ${t.version + 2}` }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^publish/i }));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(publish.mock.calls[0][0].version).toBe(t.version);
  });

  it('follows the newer version once focus leaves with nothing changed', () => {
    const { rerender } = render(<TemplateEditorView id={t.id} />);
    const city = within(screen.getByTestId('cell-mpg_city-0')).getByRole('textbox');
    act(() => city.focus());

    bundle = { ...authorBundle(), template: newerVersion() };
    rerender(<TemplateEditorView id={t.id} />);
    expect(highway()).toHaveValue(String(t.trims[0].attributes.mpg_highway));

    act(() => city.blur());

    expect(highway()).toHaveValue('41');
    expect(screen.getByText(new RegExp(`v${t.version + 2}\\b`))).toBeInTheDocument();
    expect(screen.queryByText(/was published while you/)).not.toBeInTheDocument();
  });

  it('never moves back to an older version a lagging read returns', () => {
    bundle = { ...authorBundle(), template: newerVersion() };
    const { rerender } = render(<TemplateEditorView id={t.id} />);

    bundle = authorBundle();
    rerender(<TemplateEditorView id={t.id} />);

    expect(screen.getByText(new RegExp(`v${t.version + 2}\\b`))).toBeInTheDocument();
    expect(highway()).toHaveValue('41');
  });

  it('loads the newer version from the notice without fetching anything', () => {
    const { rerender } = render(<TemplateEditorView id={t.id} />);
    edit();
    bundle = { ...authorBundle(), template: newerVersion() };
    rerender(<TemplateEditorView id={t.id} />);

    fireEvent.click(
      screen.getByRole('button', { name: `Load version ${t.version + 2}` }),
    );

    expect(highway()).toHaveValue('41');
    expect(
      within(screen.getByTestId('cell-mpg_city-0')).getByRole('textbox'),
    ).toHaveValue(String(t.trims[0].attributes.mpg_city));
    expect(screen.getByText(new RegExp(`v${t.version + 2}\\b`))).toBeInTheDocument();
    expect(screen.queryByText(/was published while you had/)).not.toBeInTheDocument();
    expect(recheck).not.toHaveBeenCalled();
    expect(refetch).not.toHaveBeenCalled();
  });

  it('keeps the draft, and says so, when Reload fails', async () => {
    publish.mockRejectedValueOnce({
      status: 409,
      conflict: { expected: t.version, actual: t.version + 2 },
    });
    recheck.mockResolvedValue(null);
    render(<TemplateEditorView id={t.id} />);
    edit();
    fireEvent.click(screen.getByRole('button', { name: /^publish/i }));
    await screen.findByRole('alert');

    fireEvent.click(screen.getByRole('button', { name: /reload/i }));

    expect(await screen.findByText('Could not load this template')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('cell-mpg_city-0')).getByRole('textbox'),
    ).toHaveValue('27');
    expect(screen.getByRole('button', { name: /reload/i })).toBeInTheDocument();
  });

  // A 409 naming a version, and a Reload whose read doesn't reach it.
  const conflictThenReload = async (answer: unknown) => {
    publish.mockRejectedValueOnce({
      status: 409,
      conflict: { expected: t.version, actual: t.version + 2 },
    });
    recheck.mockResolvedValue(answer);
    render(<TemplateEditorView id={t.id} />);
    edit();
    fireEvent.click(screen.getByRole('button', { name: /^publish/i }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: /reload/i }));
    expect(await screen.findByText('Could not load this template')).toBeInTheDocument();
  };
  const keptDraft = () => {
    expect(
      within(screen.getByTestId('cell-mpg_city-0')).getByRole('textbox'),
    ).toHaveValue('27');
    expect(screen.getByRole('alert')).toHaveTextContent(`version ${t.version + 2}`);
  };

  it('keeps the draft when Reload reads a version older than the conflict named', async () => {
    // A lagging read: the version the draft is on, not the one that won.
    await conflictThenReload({ ...authorBundle(), template: t });
    keptDraft();
  });

  it('keeps the draft when Reload finds the template gone', async () => {
    await conflictThenReload({ ...authorBundle(), template: null });
    keptDraft();
  });

  it('takes the editors out of reach while a publish is in flight', () => {
    const inertAround = () => screen.getByTestId('cell-mpg_city-0').closest('[inert]');
    const { rerender } = render(<TemplateEditorView id={t.id} />);
    expect(inertAround()).toBeNull();

    publishPending = true;
    rerender(<TemplateEditorView id={t.id} />);
    expect(inertAround()).not.toBeNull();

    publishPending = false;
    rerender(<TemplateEditorView id={t.id} />);
    expect(inertAround()).toBeNull();
  });

  it('starts from the template the publish answered with, not a read after it', async () => {
    const stored = {
      ...t,
      version: t.version + 1,
      trims: t.trims.map((trim, i) =>
        i === 0 ? { ...trim, attributes: { ...trim.attributes, mpg_city: 27 } } : trim,
      ),
    } as Template;
    publish.mockResolvedValue(stored);
    render(<TemplateEditorView id={t.id} />);
    edit();
    fireEvent.click(screen.getByRole('button', { name: /^publish/i }));

    // The mocked query still answers with the old version, as a lagging read
    // would; the page is on the published one regardless.
    await waitFor(() =>
      expect(screen.getByText(new RegExp(`v${t.version + 1}\\b`))).toBeInTheDocument(),
    );
    expect(
      within(screen.getByTestId('cell-mpg_city-0')).getByRole('textbox'),
    ).toHaveValue('27');
    expect(screen.getByRole('button', { name: /^publish/i })).toBeDisabled();
    expect(refetch).not.toHaveBeenCalled();
  });

  it('does not follow a newer version while a cell holds text that did not parse', () => {
    const { rerender } = render(<TemplateEditorView id={t.id} />);
    const city = within(screen.getByTestId('cell-mpg_city-0')).getByRole('textbox');
    act(() => city.focus());
    fireEvent.change(city, { target: { value: '27mpg' } });

    bundle = { ...authorBundle(), template: newerVersion() };
    rerender(<TemplateEditorView id={t.id} />);
    act(() => city.blur());

    // Refused by the cell, so not in the draft, but not thrown away either.
    expect(city).toHaveAttribute('aria-invalid', 'true');
    expect(city).toHaveValue('27mpg');
    expect(screen.getByText(new RegExp(`v${t.version}\\b`))).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: `Load version ${t.version + 2}` }),
    ).toBeInTheDocument();
  });

  it('reloads onto the version it reloaded, body and all, before letting the draft re-seed', async () => {
    // The conflict panel exists to stop a lost update, so its Reload must not
    // cause one. Clearing the draft and firing refetch() without awaiting it
    // lets the seeding effect run first: the draft is re-seeded from the stale
    // cached template while loadedVersion advances to the fresh one, and the
    // next Publish sends the new version with the old body -- the worker's CAS
    // passes and curator B's edits are gone.
    //
    // The refetch here resolves to genuinely newer data, a tick later, the way
    // a real one does. A bare jest.fn() cannot tell the two orderings apart.
    const newer = {
      ...t,
      version: t.version + 2,
      trims: t.trims.map((trim, i) =>
        i === 0 ? { ...trim, attributes: { ...trim.attributes, mpg_highway: 41 } } : trim,
      ),
    } as Template;
    recheck.mockImplementation(async () => {
      await Promise.resolve();
      bundle = { ...authorBundle(), template: newer };
      return bundle;
    });
    publish.mockRejectedValueOnce({
      status: 409,
      conflict: { expected: t.version, actual: t.version + 2 },
    });

    render(<TemplateEditorView id={t.id} />);
    edit();
    fireEvent.click(screen.getByRole('button', { name: /^publish/i }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: /reload/i }));

    // The version on the page and the body under it are the same document.
    await waitFor(() =>
      expect(screen.getByText(new RegExp(`v${t.version + 2}`))).toBeInTheDocument(),
    );
    expect(
      within(screen.getByTestId('cell-mpg_highway-0')).getByRole('textbox'),
    ).toHaveValue('41');

    // And what a further edit publishes carries the other curator's change
    // rather than overwriting it under their version number.
    publish.mockResolvedValue({ ...newer, version: newer.version + 1 });
    edit();
    fireEvent.click(screen.getByRole('button', { name: /^publish/i }));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(2));
    const { payload, version } = publish.mock.calls[1][0];
    expect(version).toBe(t.version + 2);
    expect(payload.trims[0].attributes.mpg_highway).toBe(41);
  });

  it('reports the normalisation when a typed value is not what gets stored', () => {
    render(<TemplateEditorView id={t.id} />);
    const input = within(screen.getByTestId('cell-fuel_tank_capacity_gal-0')).getByRole(
      'textbox',
    );
    fireEvent.change(input, { target: { value: '16.000000' } });
    fireEvent.blur(input);
    expect(
      screen.getByText(/What the editor changed that you didn't type/),
    ).toBeInTheDocument();
    expect(screen.getByText(/stored as the number 16/)).toBeInTheDocument();
  });

  it('gives one trim its own value for a shared attribute, and publishes the divergence', async () => {
    // The capability the migration exists to add, end to end: a curator takes
    // an attribute stated once for the whole model-year, gives a single trim a
    // different answer, and the payload that reaches the worker carries it.
    render(<TemplateEditorView id={t.id} />);
    fireEvent.click(
      within(screen.getByTestId('rail-number_of_doors')).getByRole('button', {
        name: /set per trim/i,
      }),
    );
    const cell = within(screen.getByTestId('cell-number_of_doors-0')).getByRole(
      'textbox',
    );
    fireEvent.change(cell, { target: { value: '2' } });
    fireEvent.blur(cell);

    fireEvent.click(screen.getByRole('button', { name: /^publish/i }));
    await waitFor(() => expect(publish).toHaveBeenCalled());
    const { payload } = publish.mock.calls[0][0];
    // On the trims, and nowhere else: the worker refuses an attribute that
    // lives on the template and a trim at once.
    expect(payload.attributes.number_of_doors).toBeUndefined();
    expect(payload.trims[0].attributes.number_of_doors).toBe(2);
    expect(payload.trims[1].attributes.number_of_doors).toBe(4);
  });

  describe('editing a trim name', () => {
    // The trim rows used to be keyed by the trim name, which the name input
    // rewrites on every keystroke: React found no matching key, unmounted the
    // whole subtree and mounted a fresh one, so the <input> DOM node and its
    // focus were destroyed after one character and every in-flight draft in
    // that column went with it.
    it('keeps focus while a multi-character name is typed', () => {
      render(<TemplateEditorView id={t.id} />);
      const name = screen.getAllByLabelText('Trim name')[0];
      name.focus();

      fireEvent.change(name, { target: { value: 'L' } });
      expect(document.activeElement).toBe(name);
      fireEvent.change(name, { target: { value: 'LE' } });
      expect(document.activeElement).toBe(name);
      fireEvent.change(name, { target: { value: 'LE Hybrid' } });

      expect(document.activeElement).toBe(name);
      expect(screen.getAllByLabelText('Trim name')[0]).toHaveValue('LE Hybrid');
    });

    it('does not discard a selector being typed in the same trim', () => {
      // SelectorField holds the raw text locally and commits on blur, so a
      // remount mid-typing loses the text without ever committing it.
      render(<TemplateEditorView id={t.id} />);
      const style = screen.getAllByLabelText('Style name')[0];
      fireEvent.change(style, { target: { value: 'Hybrid LE' } });

      const name = screen.getAllByLabelText('Trim name')[0];
      fireEvent.change(name, { target: { value: 'LE Hybrid' } });

      expect(screen.getAllByLabelText('Style name')[0]).toHaveValue('Hybrid LE');
    });

    it('renames only the trim that was renamed', () => {
      render(<TemplateEditorView id={t.id} />);
      fireEvent.change(screen.getAllByLabelText('Trim name')[0], {
        target: { value: 'LE Hybrid' },
      });
      const names = screen
        .getAllByLabelText('Trim name')
        .map((n) => n.getAttribute('value'));
      expect(names[0]).toBe('LE Hybrid');
      expect(names.slice(1)).toEqual(t.trims.slice(1).map((trim) => trim.name));
    });
  });

  it('is read only, with no publish button, without a developer license', () => {
    bundle = {
      ...authorBundle(),
      entitlement: {
        kind: 'license-required',
        canPublish: false,
        canSetHardwareTemplateId: false,
        mintedVehicles: 4212,
        reason: 'Creating or editing a template takes a DIMO developer license.',
        reasonDetail: { key: 'licenseRequired' },
      },
    };
    render(<TemplateEditorView id={t.id} />);
    expect(screen.queryByRole('button', { name: /^publish/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /add trim/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /remove trim/i })).toBeNull();
    // The grid renders values as text rather than fields, and the selector
    // editor keeps its labelled fields but marks every one readonly. The
    // guarantee is that nothing on the page is editable, not that nothing has
    // a textbox role.
    expect(
      within(screen.getByTestId('cell-mpg_city-0')).queryByRole('textbox'),
    ).toBeNull();
    expect(screen.queryAllByRole('combobox')).toHaveLength(0);
    screen
      .queryAllByRole('textbox')
      .forEach((field) => expect(field).toHaveAttribute('readonly'));
  });

  const lockedOut = (kind: string, key: 'licenseRequired' | 'licenseUnavailable') => ({
    ...authorBundle(),
    entitlement: {
      kind,
      canPublish: false,
      canSetHardwareTemplateId: false,
      mintedVehicles: 0,
      reason: 'read only',
      reasonDetail: { key } as Entitlement['reasonDetail'],
    },
  });
  const showTab = () =>
    act(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'visible',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });

  it('checks the license again when the tab comes back, and unlocks without a reload', async () => {
    bundle = lockedOut('license-required', 'licenseRequired');
    // The license was created in the meantime: the re-check answers licensed.
    recheck.mockImplementation(async () => {
      bundle = authorBundle();
      return bundle;
    });
    render(<TemplateEditorView id={t.id} />);
    expect(screen.queryByRole('button', { name: /^publish/i })).toBeNull();

    showTab();

    await waitFor(() => expect(recheck).toHaveBeenCalledTimes(1));
    // Re-seeded from the fresh bundle, so nothing reads as changed.
    expect(await screen.findByRole('button', { name: /^publish/i })).toBeDisabled();
    expect(refetch).not.toHaveBeenCalled();
  });

  it('keeps the page as it was when the re-check fails', async () => {
    bundle = lockedOut('license-required', 'licenseRequired');
    recheck.mockResolvedValue(null);
    render(<TemplateEditorView id={t.id} />);
    showTab();
    await waitFor(() => expect(recheck).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('status')).toHaveTextContent('A developer license is needed');
    expect(
      screen.getByRole('link', { name: 'Create a developer license' }),
    ).toBeInTheDocument();
  });

  it('leaves an editor that can publish alone when the tab comes back', () => {
    render(<TemplateEditorView id={t.id} />);
    showTab();
    expect(recheck).not.toHaveBeenCalled();
  });

  it('checks access again in place when the check itself failed', async () => {
    bundle = lockedOut('unavailable', 'licenseUnavailable');
    recheck.mockResolvedValue(null);
    render(<TemplateEditorView id={t.id} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(recheck).toHaveBeenCalledTimes(1));
    // Still failing: the banner and its button stay, no error page.
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeEnabled();
  });
});
