import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import { ConfigurationForm } from '@/app/license/[tokenId]/sharing/components/ConfigurationForm';
import messages from '../../../messages/en/configurator.json';
import { DynamicFormProps } from '@/app/license/[tokenId]/sharing/components/ConfigurationForm/types';

jest.mock('@/gql', () => ({
  gql: (s: unknown) => s,
  useFragment: (_d: unknown, f: unknown) => f,
}));
let mockBrands: { name: string }[] = [];
jest.mock('@/hooks/useLicenseBrands', () => ({
  useLicenseBrands: () => ({ data: { workspace: null, brands: mockBrands } }),
}));
jest.mock('@/hooks/useTeam', () => ({
  useTeam: () => ({ isOwner: true, ownerAddress: '0x1' }),
}));
jest.mock('react-syntax-highlighter', () => ({
  Prism: ({ children }: { children: string }) => <pre>{children}</pre>,
}));
jest.mock('react-syntax-highlighter/dist/esm/styles/prism', () => ({ oneDark: {} }));

const license = {
  tokenId: 42,
  clientId: '0xclient',
  owner: '0x1',
  redirectURIs: { nodes: [{ uri: 'https://app.example/callback' }] },
};

const nextWeek = () => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + 7);
  return date.toISOString();
};

const renderForm = (
  values: Partial<DynamicFormProps>,
  submit = jest.fn(),
  forLicense: typeof license = license,
) => {
  const Form = () => {
    const methods = useForm<DynamicFormProps>({
      defaultValues: {
        configuration_name: 'My config',
        redirectUri: 'https://app.example/callback',
        language: '',
        emailRequest: 'optional',
        ...values,
      } as DynamicFormProps,
    });
    return (
      <FormProvider {...methods}>
        <ConfigurationForm license={forLicense as never} submit={submit} />
      </FormProvider>
    );
  };
  render(<Form />);
  return submit;
};

const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));

describe('ConfigurationForm', () => {
  afterEach(() => {
    mockBrands = [];
  });

  // With the name, above the type: login and share both show it.
  it.each(['ShareVehiclesWithDimo', 'LoginWithDimo'] as const)(
    'asks for the brand in Basics for %s',
    (component) => {
      mockBrands = [{ name: 'Fleet App' }, { name: 'Consumer App' }];
      renderForm({ component, expirationDate: nextWeek() });
      const basics = screen.getByRole('heading', { name: 'Basics' }).parentElement!;
      expect(within(basics).getByText('Brand')).toBeInTheDocument();
      expect(
        within(basics).getByRole('option', { name: 'Consumer App' }),
      ).toBeInTheDocument();
      expect(screen.getAllByText('Brand')).toHaveLength(1);
    },
  );

  it('asks for no brand when the license has only one', () => {
    mockBrands = [{ name: 'Fleet App' }];
    renderForm({ component: 'LoginWithDimo' });
    expect(screen.queryByText('Brand')).toBeNull();
  });

  it('offers no Save on a license another wallet owns', () => {
    renderForm({}, jest.fn(), { ...license, owner: '0x2' });
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(
      screen.getByText('Only the team owner can change configurations.'),
    ).toBeInTheDocument();
  });

  it('needs a template ID for a template share', async () => {
    const submit = renderForm({
      component: 'ShareVehiclesWithDimo',
      permissionsMode: 'template',
      expirationDate: nextWeek(),
    });
    save();
    expect(
      await screen.findByText('Enter a permissions template ID'),
    ).toBeInTheDocument();
    expect(submit).not.toHaveBeenCalled();
  });

  it('needs at least one custom permission', async () => {
    const submit = renderForm({
      component: 'ShareVehiclesWithDimo',
      permissionsMode: 'custom',
      permissions: [],
      expirationDate: nextWeek(),
    });
    save();
    expect(await screen.findByText('Choose at least one permission')).toBeInTheDocument();
    expect(submit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Non Location Telemetry/ }));
    save();
    await waitFor(() => expect(submit).toHaveBeenCalled());
  });

  it('needs a redirect URI', async () => {
    const submit = renderForm({ component: 'LoginWithDimo', redirectUri: '' });
    save();
    expect(await screen.findByText('Redirect URI is required')).toBeInTheDocument();
    expect(submit).not.toHaveBeenCalled();
  });

  it('saves a plain login without an end date', async () => {
    const submit = renderForm({ component: 'LoginWithDimo' });
    save();
    await waitFor(() => expect(submit).toHaveBeenCalled());
  });

  it('needs an end date for a share, and not a past one', async () => {
    const submit = renderForm({
      component: 'ShareVehiclesWithDimo',
      permissionsMode: 'template',
      permissionTemplateId: '1',
    });
    save();
    expect(await screen.findByText('Expiration date is required')).toBeInTheDocument();
    expect(submit).not.toHaveBeenCalled();
  });

  it('closes the date picker on a pick and offers no past days', async () => {
    renderForm({ component: 'ShareVehiclesWithDimo', permissionsMode: 'template' });
    fireEvent.click(screen.getByRole('textbox', { name: /Expiration date/ }));
    const next = screen.getByRole('button', { name: 'Next month' });
    fireEvent.click(next);
    // Any day next month is in the future.
    const calendar = next.closest('.absolute') as HTMLElement;
    fireEvent.click(within(calendar).getByRole('button', { name: '15' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Next month' })).toBeNull(),
    );

    fireEvent.click(screen.getByRole('textbox', { name: /Expiration date/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByRole('button', { name: '15' })).toBeDisabled();
  });

  it("says why it can't save without a redirect URI and links to the Sharing tab", () => {
    renderForm({ redirectUri: '' }, jest.fn(), {
      ...license,
      tokenId: 1254,
      redirectURIs: { nodes: [] },
    });
    expect(screen.getByText(messages.form.connection.noRedirectUri)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add a redirect URI' })).toHaveAttribute(
      'href',
      '/license/1254/sharing',
    );
  });

  it('shows no notice when the license has a redirect URI', () => {
    renderForm({});
    expect(screen.queryByText(messages.form.connection.noRedirectUri)).toBeNull();
  });

  it('leaves the template ID empty with a hint', () => {
    renderForm({ component: 'ShareVehiclesWithDimo', permissionsMode: 'template' });
    const input = screen.getByLabelText(/Permissions template ID/);
    expect(input).not.toHaveAttribute('placeholder');
    expect(input).toHaveValue('');
    expect(screen.getByText(messages.form.share.templateIdHint)).toBeInTheDocument();
  });
});
