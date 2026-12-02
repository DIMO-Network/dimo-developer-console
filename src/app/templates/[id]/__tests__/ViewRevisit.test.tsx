import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import camry from '@/utils/__fixtures__/toyota_camry_2020.json';
import { vehicleVocab } from '@/utils/__fixtures__/vehicleVocab';
import { TemplateEditorView } from '../components/View';
import type { Template } from '@/types/template';

// The real useTemplate and query cache, no mocks: coming back to a template
// renders the copy cached from the last visit, then refetches it (staleTime 0).
// Another curator published in between, so the refetch is newer.

const t = camry as unknown as Template;
const bundle = (template: Template) => ({
  template,
  vocabulary: vehicleVocab,
  entitlement: {
    kind: 'licensed',
    canPublish: true,
    canSetHardwareTemplateId: false,
    mintedVehicles: 0,
    reason: 'licensed',
    reasonDetail: { key: 'licensed', via: 'owner', tokenId: 472, alias: 'DEMO App' },
  },
});

const realFetch = global.fetch;
let client: QueryClient;
afterEach(() => {
  global.fetch = realFetch;
  client.clear();
});

it('shows the newer version, body and number together, when a revisit refetches one', async () => {
  const newer = {
    ...t,
    version: t.version + 2,
    trims: t.trims.map((trim, i) =>
      i === 0 ? { ...trim, attributes: { ...trim.attributes, mpg_highway: 41 } } : trim,
    ),
  } as Template;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['template', t.id], bundle(t));
  let answer!: (r: unknown) => void;
  global.fetch = jest.fn(
    () => new Promise((resolve) => (answer = resolve)),
  ) as unknown as typeof fetch;

  render(
    <QueryClientProvider client={client}>
      <TemplateEditorView id={t.id} />
    </QueryClientProvider>,
  );
  const highway = () =>
    within(screen.getByTestId('cell-mpg_highway-0')).getByRole('textbox');

  // The cached copy first, as before.
  expect(highway()).toHaveValue(String(t.trims[0].attributes.mpg_highway));
  expect(screen.getByText(new RegExp(`v${t.version}\\b`))).toBeInTheDocument();

  // Then the refetch lands with the newer version.
  await waitFor(() => expect(global.fetch).toHaveBeenCalled());
  answer({ ok: true, status: 200, json: async () => bundle(newer) });

  await waitFor(() => expect(highway()).toHaveValue('41'));
  expect(screen.getByText(new RegExp(`v${t.version + 2}\\b`))).toBeInTheDocument();
});
