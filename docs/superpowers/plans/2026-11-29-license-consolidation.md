# License Consolidation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put everything about a license, its vehicles included, under `/license/:tokenId/…`, with one header, a setup checklist and four tabs (Vehicles · Sharing links · Branding · Developer access). Every old URL redirects.

**Architecture:** `src/app/license/[tokenId]/layout.tsx` wraps the authorized route layout around a client `LicenseShell`. The shell owns the license query, the redirect URI overlay, the header, the checklist and the tab bar, and hands the license to tab pages through `useLicenseShell()`. Each tab is a real route. The sharing editor and vehicle detail nest under their tabs. Old routes are either `next.config.mjs` redirects (static) or small client resolver pages (when a clientId or vehicle must be looked up).

**Tech Stack:** Next.js App Router, TypeScript, Tailwind, next-intl, TanStack Query via `useIdentityQuery`, Jest + RTL.

**Spec:** `docs/superpowers/specs/2026-11-26-license-consolidation-design.md`. Read it before any task.

## Global Constraints

- App Router only. Wallet and crypto code stays client-side.
- Import modules, never folder barrels (`@/hooks`, `@/hoc`).
- Queries are `gql()` strings run by `useIdentityQuery`. After adding, changing or deleting any `gql()` (fragments included), run `npm run compile`. Never hand-edit `src/gql/`.
- Owner-only UI keeps using `OwnerAction` and `useIsLicenseOwner`.
- Copy goes in `messages/en/*.json`. Task 8 translates it into es, ja, zh-Hans and zh-Hant (console uses informal 你). A missing key in a non-en locale falls back to English, so tasks 1–7 add English only.
- Every namespace a route's code reads must be listed in `src/i18n/messages.ts` `SECTION_MESSAGES` for that route (`__tests__/unit/i18n/routeMessages.test.ts` enforces it). Every key the code reads must exist in en (`messageKeys.test.ts`).
- Moves use `git mv`, so history follows. Update test imports in the same task.
- Before each commit: `npx tsc --noEmit`, `npm run lint`, `npm test` all pass. Update snapshots only on purpose (`npm run test:update-snap`).
- Commits are authored as `james.li.upenn@gmail.com` (already the repo's git config). The message says why, and ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A pre-registry API key.** A license whose signer has no row in the console-api signer registry (keys made before the registry existed) must count as having an API key. Otherwise established owners get a checklist they can't clear. Test in Task 1.
2. **The console-access key alone.** A license whose only signer is the owner's console key (registry note `Console`) or member wallets (kind `MEMBER`) must not tick "Create an API key". Test in Task 1.
3. **A license without a redirect URI.** `useValidDeveloperLicenses` drops licenses with no redirect URI. The Vehicles tab and vehicle detail must use the shell's own license, not that list, or the license looks "not shared". Test in Task 5.
4. **Old details links with `?tab=`.** `/license/42/details?tab=config` must land on `/access` and `?tab=brand` on `/branding`, not on Vehicles. Test in Task 3.
5. **A pending redirect URI across tabs.** A URI added on Developer access, then switching to Sharing links before Identity indexes it, must still count for the checklist and still appear on return. The overlay lives in the shell. Test in Task 4.

---

### Task 1: Route helpers and setup progress (pure)

**Files:**
- Create: `src/app/license/[tokenId]/licenseRoutes.ts`
- Create: `src/app/license/[tokenId]/setupProgress.ts`
- Test: `__tests__/unit/pages/license/licenseRoutes.test.ts`, `__tests__/unit/pages/license/setupProgress.test.ts`

**Interfaces:**
- Produces:
  - `type LicenseTab = 'vehicles' | 'sharing' | 'branding' | 'access'`
  - `LICENSE_TABS: readonly LicenseTab[]`, in that order
  - `licenseHref(tokenId: number | string, tab: LicenseTab, ...rest: (string | number)[]): string`
  - `visibleTabs(o: { isMember: boolean; dataAccessEnabled: boolean }): LicenseTab[]`
  - `defaultTab(o: same): LicenseTab`
  - `tabFromPath(pathname: string): LicenseTab | null`
  - `countApiKeys(o: { signers: string[]; registry: Map<string, LicenseSignerRecord> }): number`
  - `type SetupStepId = 'redirectUri' | 'apiKey' | 'sharingLink'`
  - `interface SetupStep { id: SetupStepId; done: boolean; required: boolean; href: string }`
  - `setupProgress(o: { tokenId: number; redirectUriCount: number; apiKeyCount: number; sharingLinkCount: number }): { steps: SetupStep[]; requiredDone: number; requiredTotal: number; complete: boolean }`

- [ ] **Step 1: Write the failing tests**

```ts
// licenseRoutes.test.ts
expect(licenseHref(42, 'vehicles', 1234)).toBe('/license/42/vehicles/1234');
expect(licenseHref('42', 'sharing', 'new')).toBe('/license/42/sharing/new');
expect(visibleTabs({ isMember: false, dataAccessEnabled: false })).toEqual(['vehicles', 'sharing', 'branding', 'access']);
expect(visibleTabs({ isMember: true, dataAccessEnabled: false })).toEqual(['sharing', 'branding', 'access']);
expect(visibleTabs({ isMember: true, dataAccessEnabled: true })).toEqual(['vehicles', 'sharing', 'branding', 'access']);
expect(defaultTab({ isMember: true, dataAccessEnabled: false })).toBe('sharing');
expect(defaultTab({ isMember: false, dataAccessEnabled: false })).toBe('vehicles');
expect(tabFromPath('/license/42/vehicles/1234')).toBe('vehicles');
expect(tabFromPath('/license/42/sharing/cfg-1')).toBe('sharing');
expect(tabFromPath('/license/42')).toBeNull();

// setupProgress.test.ts
const rec = (kind: SignerKind, note: string | null = null) => ({ kind, note, disabledAt: null /* other fields */ });
it('counts a signer the registry has never seen (keys from before the registry)', () =>
  expect(countApiKeys({ signers: ['0xAAA'], registry: new Map() })).toBe(1));
it('does not count the console key or member wallets', () =>
  expect(countApiKeys({ signers: ['0xAAA', '0xBBB'], registry: new Map([['0xaaa', rec('API_KEY', 'Console')], ['0xbbb', rec('MEMBER')]]) })).toBe(0));
it('matches addresses case-insensitively', () =>
  expect(countApiKeys({ signers: ['0xAAA'], registry: new Map([['0xaaa', rec('API_KEY')]]) })).toBe(1));
it('is complete with a redirect URI and an API key, whatever the sharing links', () => {
  const p = setupProgress({ tokenId: 42, redirectUriCount: 1, apiKeyCount: 1, sharingLinkCount: 0 });
  expect(p).toMatchObject({ complete: true, requiredDone: 2, requiredTotal: 2 });
  expect(p.steps.find((s) => s.id === 'sharingLink')).toMatchObject({ required: false, done: false, href: '/license/42/sharing/new' });
});
it('points the first two steps at Developer access', () => {
  const p = setupProgress({ tokenId: 42, redirectUriCount: 0, apiKeyCount: 0, sharingLinkCount: 3 });
  expect(p).toMatchObject({ complete: false, requiredDone: 0 });
  expect(p.steps.slice(0, 2).map((s) => s.href)).toEqual(['/license/42/access', '/license/42/access']);
});
```

- [ ] **Step 2: Run and see them fail.** `npx jest __tests__/unit/pages/license/licenseRoutes.test.ts __tests__/unit/pages/license/setupProgress.test.ts`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement both modules.** `countApiKeys` skips a signer when the registry row (looked up lowercase) has `kind === 'MEMBER'` or `note === CONSOLE_KEY_NOTE`. Import `CONSOLE_KEY_NOTE` from the Signers folder's `consoleAccessCopy.ts` (Task 3 moves that file; update the import then). `tabFromPath` matches `^/license/[^/]+/(vehicles|sharing|branding|access)(/|$)`.
- [ ] **Step 4: Run the tests and see them pass.**
- [ ] **Step 5: Commit.** `feat(license): route and setup-progress helpers for the license shell`

---

### Task 2: Configurator becomes the Sharing links route

**Files:**
- Move: `src/app/license/[tokenId]/configurator/**` → `src/app/license/[tokenId]/sharing/**`
- Modify: every `/license/${…}/configurator` link. Today: `ConfigurationList.tsx:84,115`, `new/components/View/View.tsx:58,92`, `[id]/components/View/View.tsx:142`, `ListView.tsx:84`, `LicenseCard.tsx:119,140`, `details/components/View/OverviewQuickActions.tsx:34`, `details/components/Vehicles/Vehicles.tsx:85`. Use `licenseHref`.
- Modify: `next.config.mjs` `redirects()`
- Modify: `src/config/navigation.ts` (`LICENSE_CONFIGURATOR_REGEX` → sharing paths)
- Test: update imports in `__tests__/unit/configurator/*`. Update `__tests__/unit/config/pageTitle.test.ts` and `__tests__/unit/pages/pageTitles.test.ts`. Add `__tests__/unit/config/redirects.test.ts`.

**Interfaces:**
- Consumes: `licenseHref` (Task 1)
- Produces: routes `/license/:id/sharing`, `/sharing/new`, `/sharing/:configId`. Module paths `@/app/license/[tokenId]/sharing/components/{ListView,ConfigurationList,ConfigurationForm,OutputPrint}` and `@/app/license/[tokenId]/sharing/utils/configuration`.

- [ ] **Step 1: Write the failing redirect test.** Import `next.config.mjs` and await `redirects()`. Assert it contains, in order before any catch-all:
  - `{ source: '/license/:tokenId/configurator', destination: '/license/:tokenId/sharing', permanent: true }`
  - `{ source: '/license/:tokenId/configurator/:path*', destination: '/license/:tokenId/sharing/:path*', permanent: true }`

  If importing the config pulls in Sentry or next-intl wrappers that break under Jest, export the rule list from `src/config/redirects.mjs`, have `next.config.mjs` spread it, and test that file instead.
- [ ] **Step 2: Run it and see it fail.**
- [ ] **Step 3: `git mv` the folder, fix imports (`grep -rn "license/\[tokenId\]/configurator" src __tests__`), switch links to `licenseHref`, and add the redirect rules.** In `navigation.ts`, `/license/:id/sharing(/…)?` maps to `navigation.pageTitles.sdkConfigurator` for now (Task 3 replaces it).
- [ ] **Step 4: Run `npm test`, `npx tsc --noEmit` and `npm run lint`. All pass.**
- [ ] **Step 5: Commit.** `refactor(license): serve sharing links at /sharing ahead of the license tabs`

---

### Task 3: License shell, with Developer access, Branding, Sharing links and Vehicles tabs

**Files:**
- Replace: `src/app/license/[tokenId]/layout.ts` → `layout.tsx`. It composes `authorizedRouteLayout('/license/[tokenId]')` around `<LicenseShell params={params}>`.
- Create: `src/app/license/[tokenId]/components/LicenseShell.tsx` (query, providers, layout chrome)
- Create: `src/app/license/[tokenId]/components/LicenseShellContext.tsx`
- Create: `src/app/license/[tokenId]/components/LicenseHeader.tsx` (breadcrumb, alias, rename, `#tokenId`, client ID, stats)
- Create: `src/app/license/[tokenId]/components/LicenseTabs.tsx`
- Create: `src/app/license/[tokenId]/components/HeaderStats.tsx` (vehicle count, plus credits from today's `Usage` logic)
- Move: `details/components/redirectUriOverlay.tsx` → `components/redirectUriOverlay.tsx`
- Move: `details/components/{Signers,DeveloperJwts,RedirectUris,shared}` → `access/components/…`
- Move: `details/components/Brand` → `branding/components/Brand`
- Move: `src/app/license/vehicles/[clientId]/components/{VehicleDetailsTable,RenounceVehicleModal}` → `src/app/license/[tokenId]/vehicles/components/…`
- Create pages: `[tokenId]/page.tsx` (client: replace to `licenseHref(tokenId, defaultTab(...))`), `access/page.tsx`, `branding/page.tsx`, `vehicles/page.tsx` + `vehicles/components/VehiclesTab.tsx`
- Modify: `sharing/components/ListView/ListView.tsx`, `sharing/new/components/View/View.tsx` and `sharing/[id]/components/View/View.tsx`. Each drops its own query and breadcrumb, reads `useLicenseShell()`, and calls `setTrail`.
- Modify: `ConfigurationForm.tsx:222` link → `licenseHref(tokenId, 'access')`
- Delete: `details/page.tsx`, `details/components/View/*`, `details/components/Vehicles/*`, `details/components/Usage/*` (logic moved into `HeaderStats`), `OverviewQuickActions`
- Modify: `next.config.mjs` (details redirects), `src/config/navigation.ts`, `src/i18n/messages.ts` (`'/license/[tokenId]'` gains `'vehicles'`), `LicenseCard.tsx` (card click and View link → `/license/${tokenId}`; vehicle count → `licenseHref(tokenId, 'vehicles')`)
- Messages (en, `license.json`): `shell.tabs.{vehicles,sharing,branding,access}` = "Vehicles", "Sharing links", "Branding", "Developer access". `shell.stats.vehicles` = "{count, plural, one {# vehicle} other {# vehicles}}". `shell.stats.credits` = "{credits} credits used". `shell.stats.creditsNeedToken` = "Create a developer token to see usage". `shell.newSharingLink` = "New sharing link". Delete keys only the deleted files read.
- Tests:
  - Move `__tests__/unit/pages/license/[tokenId]/details/*` → `__tests__/unit/pages/license/[tokenId]/{access,branding}/*` and fix imports.
  - Delete `View.test.tsx`, `OverviewQuickActions.test.tsx`, `VehiclesTab.test.tsx` and `Usage.test.tsx`. Port Usage's cases to `HeaderStats.test.tsx`.
  - Move `__tests__/unit/pages/license/vehicles/*` table tests and fix imports.
  - Add `LicenseShell.test.tsx`, `VehiclesTab.test.tsx` and redirect cases.

**Interfaces:**
- Consumes: Task 1 helpers; Task 2 sharing modules.
- Produces:
  - `GET_LICENSE_SHELL`: `query GetLicenseShell($tokenId: Int!) { developerLicense(by:{tokenId:$tokenId}) { ...DeveloperLicenseSummaryFragment ...SignerFragment ...RedirectUriFragment ...DeveloperJwtsFragment ...BrandFragment ...UserConfigurationFragment } }`. Spread fragments by name only, and import no component module into the shell for its fragment.
  - `useLicenseShell(): { tokenId: number; license: NonNullable<GetLicenseShellQuery['developerLicense']>; summary: DeveloperLicenseSummaryFragmentFragment; isOwner: boolean; refetch: () => Promise<void>; setTrail: (label: string | null) => void }`. `refetch` keeps today's `IDENTITY_INDEX_DELAY_MS` delay.
  - `useShellLicense(): LocalDeveloperLicense`, built from the shell's license (alias, clientId, tokenId, owner, redirectURIs, signers).
  - `VehicleDetailsTable` props gain `licenseTokenId: number`.

- [ ] **Step 1: Write the failing tests.**
  - `LicenseShell.test.tsx` (mock `useIdentityQuery`, `useTeam` and `next/navigation` `usePathname` as in `ListView.test.tsx`):
    - renders the alias, `#42`, and tab links `Vehicles` → `/license/42/vehicles`, `Sharing links` → `/license/42/sharing`, `Branding` → `/license/42/branding`, `Developer access` → `/license/42/access`
    - on pathname `/license/42/sharing/new` the Sharing links link has `aria-current="page"`
    - for `isMember: true` with data access off there is no Vehicles link
    - a child calling `setTrail('Toyota Camry 2020')` renders breadcrumb `Licenses / My Fleet App / Toyota Camry 2020`
  - `redirects.test.ts` (Review Focus 4). Assert these rules appear in this order:
    - `?tab=config` → `/license/:tokenId/access`, with `has: [{ type: 'query', key: 'tab', value: 'config' }]`
    - `?tab=brand` → `/license/:tokenId/branding`
    - plain `/license/:tokenId/details` → `/license/:tokenId/vehicles`
  - `VehiclesTab.test.tsx`:
    - shows the search field and the table, built with `clientId` and `licenseTokenId` from the shell
    - shows `VehicleSimulatorModal` only when `isOwner`
    - uses the shell license even when `useValidDeveloperLicenses` returns `[]` (Review Focus 3)
  - `HeaderStats.test.tsx`: "1,204 vehicles"; "—" plus "Create a developer token to see usage" linking to `/license/42/access` when there is no dev JWT; formatted credits when there is one.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Moves.** `git mv` the folders listed above and fix every import (`grep -rn "details/components\|license/vehicles/\[clientId\]/components" src __tests__`).
- [ ] **Step 4: Build the shell.**
  - The shell renders, in order: the `RedirectUriOverlayProvider` (keyed by tokenId, wrapping everything), `LicenseHeader`, a slot for Task 4's checklist, `LicenseTabs`, then `children`.
  - Loading shows `Loader`. An error shows `license.details.loadError`.
  - Tabs are `<Link>`s with `aria-current="page"` from `tabFromPath`, styled with the existing `license-tabs`/`license-tab` classes. Move the needed rules from the deleted `View.css` into `components/LicenseShell.css`.
  - Rename keeps `WorkspaceNameModal`.
- [ ] **Step 5: Build the tab pages.**
  - `access` renders `Signers`, `DeveloperJwts` and `RedirectUris` from `useLicenseShell().license`.
  - `branding` renders `Brand`.
  - `vehicles` renders `VehiclesTab`: the `Content` body of today's `VehiclesView` minus `DevLicenseSelector`, using `useShellLicense()`, with the simulator in the section header behind `OwnerAction`.
  - Each page exports `generateMetadata` with the existing `license.details.metadataTitle`.
- [ ] **Step 6: Update the sharing views to use the shell, and set up the redirects and navigation.**
  - Sharing views:
    - drop their queries and breadcrumbs;
    - `new` calls `setTrail(t('shell.newSharingLink'))`, and `[id]` calls `setTrail(config.name ?? untitled)`;
    - after create, `router.replace(licenseHref(tokenId, 'sharing', id))`.
  - Redirects:
    - `next.config.mjs` gets the three details rules ahead of the configurator rules, all `permanent: true`.
    - Next passes the query through on redirect, which is harmless.
  - `navigation.ts`:
    - replace `LICENSE_DETAILS_REGEX` and `LICENSE_CONFIGURATOR_REGEX` with one rule: `^/license/\d+(/(vehicles|sharing|branding|access)(/.*)?)?$` → `navigation.pageTitles.licenseDetails`;
    - put the vehicle-detail rule (`^/license/\d+/vehicles/\d+$` → `navigation.pageTitles.vehicle`) ahead of it, for Task 5.
- [ ] **Step 7: Run `npm run compile`, `npx tsc --noEmit`, `npm run lint` and `npm test`. All pass.** Fix `routeMessages.test` by listing namespaces, never by removing `useTranslations` calls.
- [ ] **Step 8: Check by hand with `npm run dev`.**
  - Open `/license/<id>`: it lands on Vehicles.
  - Click each tab: the header doesn't re-render a loader.
  - Open `/license/<id>/details?tab=brand`: it lands on Branding.
  - Open a sharing link: the breadcrumb is `Licenses / alias / name`.
- [ ] **Step 9: Commit.** `feat(license): one license shell with Vehicles, Sharing links, Branding and Developer access tabs`

---

### Task 4: Setup checklist

**Files:**
- Create: `src/app/license/[tokenId]/components/SetupChecklist.tsx`
- Modify: `LicenseShell.tsx` (render it between the header and the tabs), `vehicles/components/VehiclesTab.tsx` (empty state)
- Messages (en, `license.json`): `setup.title` = "Set up this license", `setup.progress` = "{done} of {total}", `setup.redirectUri` = "Add a redirect URI", `setup.apiKey` = "Create an API key", `setup.sharingLink` = "Create a sharing link", `setup.optional` = "Optional: if you use Login with DIMO", `vehiclesTab.emptyBeforeSetup` = "No vehicles yet. Finish setting up this license above to start connecting vehicles."
- Test: `__tests__/unit/pages/license/[tokenId]/SetupChecklist.test.tsx`

**Interfaces:**
- Consumes:
  - `setupProgress`, `countApiKeys` (Task 1)
  - `useLicenseShell` (Task 3)
  - `useRedirectUris(nodes)` from `components/redirectUriOverlay`
  - `useLicenseSignerRegistry(tokenId)` → `{ byAddress, isLoaded, isError }`
  - TanStack `useQuery({ queryKey: ['configurations', clientId], queryFn: () => fetchJson<IConfigurationListItem[]>(`/api/configurations?clientId=${encodeURIComponent(clientId)}`) })`, the same key and fetch as `ConfigurationList`
- Produces: `<SetupChecklist />` (no props). It renders `null` when it shouldn't show.

- [ ] **Step 1: Write the failing tests.**
  - Hidden for a non-owner.
  - Hidden while the registry or configurations are still loading, so it doesn't flash.
  - Hidden once there is 1 redirect URI and 1 counted key, with 0 sharing links.
  - Shows "1 of 2" with the redirect URI ticked and "Create an API key" linking to `/license/42/access`.
  - The sharing step shows "Optional: if you use Login with DIMO" and links to `/license/42/sharing/new`.
  - If the registry errors, it falls back to counting every Identity signer (`countApiKeys` with an empty map).
  - **Review Focus 5:** with Identity returning no redirect URIs but the overlay having recorded one (`recordUriChange(uri, true)` inside the provider), the redirect step shows done.
  - `VehiclesTab` with 0 vehicles and an incomplete checklist shows `vehiclesTab.emptyBeforeSetup`.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.** Steps render as `<Link>` rows, with a check icon from the existing `@/components/Icons` or heroicons for done steps. Use the `rounded-card bg-card p-4` card style the other sections use.
- [ ] **Step 4: Run the tests and see them pass. Then run the full `npm test`, `tsc` and lint.**
- [ ] **Step 5: Commit.** `feat(license): setup checklist until a license has a redirect URI and an API key`

---

### Task 5: Vehicle detail under the license

**Files:**
- Move: `src/app/vehicles/[tokenId]/{components,hooks,queries.ts}` → `src/app/license/[tokenId]/vehicles/[vehicleTokenId]/…`
- Create: `src/app/license/[tokenId]/vehicles/[vehicleTokenId]/page.tsx` (Suspense around `VehiclePage`, metadata as today's `/vehicles/[tokenId]/page.tsx`)
- Modify: `VehiclePage.tsx`, `VehicleHeader.tsx`, `hooks/useVehicleUrlState.ts`, `VehicleDetailsTable.tsx` (row hrefs)
- Messages (en, `vehicles.json`): `header.alsoSharedWith` = "Also shared with". Remove `header.license`, `header.vehicles` and `header.breadcrumb` if nothing else reads them.
- Tests:
  - fix imports in `__tests__/unit/pages/vehicles/*`, `__tests__/unit/hooks/subjects/useDataSummary.test.tsx` and `src/app/vehicles/[tokenId]/components/tabs/__tests__/SignalChart.test.tsx` (moves with the folder);
  - add `__tests__/unit/pages/license/[tokenId]/vehicles/VehiclePage.test.tsx` and `VehicleHeader.test.tsx`.

**Interfaces:**
- Consumes: `useLicenseShell`, `useShellLicense` and `licenseHref`.
- Produces:
  - `VehiclePage: FC<{ tokenId: number }>`: the license comes from the shell.
  - `VehicleHeader: FC<{ vehicle: VehicleDetail; otherLicenses: { tokenId: number; label: string }[] }>`
  - `useVehicleUrlState()`: returns `{ subject, tab, set }`. `license` is removed and `Patch` loses `license`.

- [ ] **Step 1: Write the failing tests.**
  - The shell license's clientId is in the vehicle's `sacds` grantees: the access path proceeds, and `useSubjectFreshness` is called with that clientId.
  - It is not a grantee: access is `'not-shared'`.
  - **Review Focus 3:** `useValidDeveloperLicenses` returns `[]`, but the shell license is a grantee: still not `'not-shared'`.
  - Another of the user's valid licenses (tokenId 7, alias "Other App") is also a grantee: the header shows "Also shared with", with a link "Other App" → `/license/7/vehicles/1234`.
  - `setTrail` is called with "Toyota Camry 2020", the same name `VehicleHeader` computes. The fallback is `header.fallbackName`.
  - A `VehicleDetailsTable` row click pushes `/license/42/vehicles/1234`.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: `git mv` and implement.**
  - `license = useShellLicense()` when the vehicle's grantees include its clientId (case-insensitive), else `undefined`.
  - `otherLicenses` = eligible valid licenses minus this one.
  - Delete the effect that synced `?license=`.
  - `VehicleHeader` loses its breadcrumb `<nav>` and `SelectWithChevron`.
  - Lift the name computation into an exported `vehicleName(vehicle, t)`, and use it in both the header and `setTrail`.
- [ ] **Step 4: Run `npm test`, `tsc` and lint. All pass.**
- [ ] **Step 5: Commit.** `feat(vehicles): vehicle pages live under their license`

---

### Task 6: Old vehicle URLs resolve into the license

**Files:**
- Replace: `src/app/vehicles/page.tsx` → renders `VehiclesRedirect` (`src/app/vehicles/components/VehiclesRedirect.tsx`). Delete `VehiclesView.tsx`.
- Create: `src/app/vehicles/[tokenId]/page.tsx` → renders `VehicleRedirect` (`src/app/vehicles/components/VehicleRedirect.tsx`)
- Replace: `src/app/license/vehicles/[clientId]/page.tsx` → renders `LicenseVehiclesRedirect`. Delete that folder's `layout.tsx`, `components/Header` and `components/View`. Keep `src/app/license/vehicles/layout.ts`.
- Modify: `src/i18n/messages.ts`. Set `'/vehicles'` and `'/license/vehicles'` to exactly what the resolvers read.
- Messages (en, `vehicles.json`): `redirect.notShared` = "This vehicle isn't shared with any of your licenses." `redirect.licenseNotFound` = "We couldn't find that license."
- Test: `__tests__/unit/pages/vehicles/redirects.test.tsx`

**Interfaces:**
- Consumes:
  - `licenseHref`
  - `useValidDeveloperLicenses` (wait for `currentUser?.smartContractAddress`, as `VehiclesView` did)
  - `VEHICLE_DETAIL` from the moved `queries.ts` (needs `sacds.nodes.grantee`)
  - the existing `DeveloperLicenseByClientIdSummary` query (move it into `LicenseVehiclesRedirect`)
- Produces: three client components, each doing `router.replace(...)` once its data is in.

- [ ] **Step 1: Write the failing tests.** Mock `next/navigation` `useRouter().replace` and `useSearchParams`.
  - `/vehicles?license=0xabc`, with license 0xabc tokenId 42 in the list → `/license/42/vehicles`.
  - `/vehicles` with exactly one license (tokenId 42) → `/license/42/vehicles`.
  - `/vehicles` with two licenses → `/licenses`.
  - `/vehicles/1234?license=0xabc&subject=did:x&tab=raw` → `/license/42/vehicles/1234?subject=did%3Ax&tab=raw`.
  - `/vehicles/1234` with no `license`, granted to license 42 only → `/license/42/vehicles/1234`.
  - `/vehicles/1234` granted to none of the user's licenses → `/licenses`, plus a `toast` with `redirect.notShared`.
  - `/license/vehicles/0xabc` → `/license/42/vehicles`. With an unknown clientId, it shows `redirect.licenseNotFound` with a link to `/licenses`.
  - It doesn't redirect while licenses are still loading.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement the three resolvers.** Each shows `Loader` while waiting. `/explorer` rules in `next.config.mjs` stay as they are, since they now land on the resolvers.
- [ ] **Step 4: Run `npm test`, `tsc` and lint. All pass.**
- [ ] **Step 5: Commit.** `feat(vehicles): old vehicle links resolve to the vehicle's license`

---

### Task 7: Sidebar, home and titles drop the standalone Vehicles

**Files:**
- Modify: `src/config/navigation.ts`.
  - Remove the Vehicles nav item, `VEHICLE_DETAIL_REGEX`, `LICENSED_VEHICLES_REGEX` and `'/vehicles'` from `pageTitles`.
  - Remove the `dataAccessEnabled` option from `getNavSections`, since nothing else reads it.
- Modify: `src/components/Menu/Menu.tsx:81-84` (stop passing `dataAccessEnabled`)
- Modify: `src/app/app/list/components/View/View.tsx`.
  - Remove the `vehicles` shortcut.
  - `visibleShortcuts(isMember: boolean)` drops its second parameter.
- Messages: remove `navigation.items.vehicles`, `navigation.pageTitles.{vehicles,licensedVehicles,sdkConfigurator}`, and the home shortcut's vehicles copy, in every locale, if nothing reads them.
- Tests:
  - update `__tests__/unit/config/navigation.test.ts`: there is no Vehicles item, and the member/data-access case is deleted;
  - update `pageTitle.test.ts`: `/license/42/vehicles/1234` → `navigation.pageTitles.vehicle`, and `/license/42`, `/license/42/sharing/new` and `/license/42/branding` → `navigation.pageTitles.licenseDetails`; drop the `/vehicles` and `/license/vehicles` rows;
  - update `pages/pageTitles.test.ts`, `Menu.test.tsx` and the home shortcuts test.

- [ ] **Step 1: Update the tests to the new expectations and see them fail.**
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run `npm test`, `tsc` and lint. All pass.**
- [ ] **Step 4: Commit.** `feat(nav): vehicles live in their license, so the sidebar and home drop their own entry`

---

### Task 8: Translate the new copy, and verify the bundle

**Files:**
- Modify: `messages/{es,ja,zh-Hans,zh-Hant}/{license,vehicles}.json`
- Test: `__tests__/unit/i18n/localeParity.test.ts` (new)

- [ ] **Step 1: Write the failing parity test.** For each of `es`, `ja`, `zh-Hans` and `zh-Hant`, every key under `license.shell`, `license.setup`, `license.vehiclesTab.emptyBeforeSetup`, `vehicles.header.alsoSharedWith` and `vehicles.redirect` exists in that locale. Each value has the same `{placeholders}` as English and keeps the `plural` branches.
- [ ] **Step 2: Run it and see it fail.**
- [ ] **Step 3: Translate.**
  - Match each locale's existing terms for "redirect URI", "API key", "developer token", "sharing link" and "license". Look them up with `grep` in the same locale's `license.json` and `configurator.json` before writing.
  - zh-Hans and zh-Hant keep their own regional terms, as in the rest of those files.
  - The console uses informal 你.
- [ ] **Step 4: Run the parity test and the full `npm test`. Both pass.**
- [ ] **Step 5: Verify the anti-goal from the spec.**
  - Run `npm run build`. In the route table, `/license/[tokenId]/branding` and `/license/[tokenId]/sharing` must not exceed the shell's first-load JS by more than their own components. Neither may list the vehicle-detail chunk.
  - In `npm run dev`, open Branding and Sharing links with the Network panel. Neither may request `GetVehiclesByClientId` or `GetVehicleDetail`. The header's `GetVehicleCountByClientId` is expected.
  - Record the route sizes in the commit message.
- [ ] **Step 6: Commit.** `feat(i18n): license shell and checklist in Spanish, Japanese and Chinese`
