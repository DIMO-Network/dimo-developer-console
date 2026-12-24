# License consolidation: one home for a license and its vehicles

**Date:** 2026-11-26
**Supersedes:** the tab layout in `2026-05-29-license-details-redesign.md` (its header survives; its four tabs do not)
**Scope:** `src/app/license/**`, `src/app/vehicles/**`, `src/config/navigation.ts`, `src/i18n/messages.ts`, `next.config.mjs`, `src/components/LicenseCard`, the home shortcuts

## Why

Everything about one license is spread over five URLs, each with its own header and breadcrumb:

| Today                                                              | What it holds                                                                                                                                           |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/license/:id/details` (tabs Overview · Config · Vehicles · Brand) | Overview repeats the vehicle count and offers "quick actions" that only switch tabs; the Vehicles tab is a count plus three buttons that leave the page |
| `/license/vehicles/:clientId`                                      | a weaker copy of the vehicle table (no search, sources or last seen), with its own back button, header and breadcrumb                                   |
| `/license/:id/configurator` (+ `/new`, `/:configId`)               | sharing links (Login with DIMO configurations), on a separate page                                                                                      |
| `/vehicles?license=` (sidebar)                                     | a license picker, then the full vehicle table                                                                                                           |
| `/vehicles/:tokenId?license=`                                      | vehicle detail; breadcrumb goes back to `/vehicles`, not to the license                                                                                 |

The vehicle list exists twice. Developer tokens are created under Config but asked for from Overview (credits) and from Vehicles. Developers come back after setup mainly to change branding and sharing links, and today each of those is a different page.

**Success:** everything about a license, including its vehicles, sits under one URL prefix with one header and one tab bar that never changes as you go deeper.

## Goals

- One license home at `/license/:tokenId/…` with a persistent header and four tabs: **Vehicles · Sharing links · Branding · Developer access**.
- Vehicles live only inside a license. The sidebar loses its Vehicles item.
- A setup checklist for new licenses, shown until it is done.
- Every old URL keeps working through redirects.

## Non-goals

- Redesigning what is inside the tabs. Signers (API keys), DeveloperJwts, RedirectUris, Brand, the configurator form and the vehicle detail page (rail, subject tabs) keep their current internals. Only their home, their wrapper and how you navigate to them change.
- The Licenses list page, apart from where its links point.
- A view of vehicles across all licenses.

## Anti-goals (a failure even if it works)

- A tab that only holds links to somewhere else.
- Any page under a license that shows a different header or breadcrumb from the others.
- A bookmark or shared link that now 404s.
- The Branding or Sharing tab loading the vehicle data or wallet stack. Concretely: a tab route adds no modules beyond what the authorized shell (`GlobalAccountProvider`) and the license layout already load, and runs no vehicle table or vehicle detail queries. The header's vehicle count query and the rename modal are fine. Check it with `next build` route sizes and a network check per tab.

## Approaches considered

1. **One route per tab, with a shared layout (chosen).** `/license/:id/vehicles | sharing | branding | access`, with `layout.tsx` rendering the header, checklist and tab bar. The sharing editor and vehicle detail nest under their tabs. The back button works, deep links work, each tab is split into its own code, and deeper pages keep the header. The cost: route folders move and old URLs need redirects.
2. **A single page with `?tab=`, as today.** Cheaper, but the sharing editor and vehicle detail can't be tabs, so they stay separate pages with their own headers. That is the scatter we are removing.
3. **Where vehicles live** (decided before the route question): inside the license (chosen); keeping both a sidebar page and a license tab; or the license as settings only with vehicles in the sidebar. We chose inside the license because today's sidebar page already forces you to pick a license first, so the separate page adds a place without adding a capability.

## Information architecture

```
Licenses › My Fleet App                                   [✎]
My Fleet App  #42
Client ID 0x3f2a…c8d1 ⧉      1,204 vehicles · 38,210 credits used
┌ Set up this license ──────────────────────────── 1 of 2 ┐   (owner, until steps 1-2 done)
│ ✓ Add a redirect URI   ○ Create an API key   ○ Optional: create a sharing link │
└──────────────────────────────────────────────────────────┘
 Vehicles │ Sharing links │ Branding │ Developer access
──────────────────────────────────────────────────────────────
 <tab content>
```

### Routes

| Route                                        | Content                                                                                                                                                                                | Source of today's code                                                                                      |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `/license/:tokenId`                          | redirects to the default tab (below)                                                                                                                                                   | new                                                                                                         |
| `/license/:tokenId/vehicles`                 | full vehicle table: search (owner address or token ID), sources, last seen, developer-token prompt when one is missing, and the simulator button (owner only, every network, as today) | `VehiclesView` `Content` without the license picker, plus `VehicleSimulatorModal` from the old Vehicles tab |
| `/license/:tokenId/vehicles/:vehicleTokenId` | vehicle detail                                                                                                                                                                         | `src/app/vehicles/[tokenId]`                                                                                |
| `/license/:tokenId/sharing`                  | sharing links list                                                                                                                                                                     | configurator `ListView` and `ConfigurationList`                                                             |
| `/license/:tokenId/sharing/new`              | new sharing link                                                                                                                                                                       | configurator `new`                                                                                          |
| `/license/:tokenId/sharing/:configId`        | edit sharing link                                                                                                                                                                      | configurator `[id]`                                                                                         |
| `/license/:tokenId/branding`                 | brand                                                                                                                                                                                  | `details/components/Brand`                                                                                  |
| `/license/:tokenId/access`                   | API keys, developer tokens, redirect URIs, in that order                                                                                                                               | `Signers`, `DeveloperJwts`, `RedirectUris`                                                                  |

Breadcrumb: `Licenses › <alias>` on tab pages; `Licenses › <alias> › <vehicle name>` and `Licenses › <alias> › <sharing link name | New sharing link>` on the nested pages. The tab bar stays visible on nested pages with its parent tab active.

### Persistent header (layout)

- Alias with the rename button (owner only, existing `WorkspaceNameModal`), `#tokenId`, and the client ID with copy button: kept from today.
- Two inline stats, replacing the Overview tab:
  - **Vehicles:** `GET_VEHICLE_COUNT_BY_CLIENT_ID`; links to the Vehicles tab.
  - **Credits used:** today's `Usage` logic. With no developer token it shows `—` and "Create a developer token to see usage", which links to `access`. It still links to pricing.
- The layout owns the license query and `RedirectUriOverlayProvider`, keyed by tokenId, so a pending redirect URI change survives tab switches as it does today and the checklist sees it.

### Setup checklist

- Shown to the license owner only (`useIsLicenseOwner`), above the tabs on every tab, while either **required** step (1 or 2) is not done. It derives from data, with no dismiss state. It applies to existing licenses too. If an owner later deletes their last redirect URI or API key, it comes back, which is intended because the license stops working without them. (Decided in discussion.)
- The progress count ("1 of 2") covers the required steps only. Step 3 is listed as optional ("Optional: if you use Login with DIMO") and never keeps the checklist open.
- Steps and their "done" signal:
  1. **Add a redirect URI:** the license has at least one (overlay-aware) redirect URI. Links to `access`.
  2. **Create an API key:** the console-api signer registry (`useLicenseSignerRegistry`) has at least one record of kind `API_KEY` that Identity also lists as a signer. Identity's raw `signers` list is not enough, because it also holds the owner's console-access key and members' wallets. Links to `access`. (Builder-check finding; my call.)
  3. **Create a sharing link:** at least one configuration, read from the existing `['configurations', clientId]` query, which the license cards already share. Links to `sharing/new`.
- It never blocks anything. Each step reads as a link.

### Default tab

- `/license/:tokenId` goes to `vehicles`.
- A team member without data access (`isMember && !dataAccessEnabled`, the same rule that hides the sidebar item today) does not see the Vehicles tab and defaults to `sharing`. The Vehicles routes show the existing "unavailable" copy if reached directly.
- An empty vehicle table for a license whose checklist isn't finished says so and points at the checklist instead of a bare "no vehicles".

### Vehicle detail under a license

- The license comes from the path, not `?license=`. `useVehicleUrlState` keeps `subject` and `tab` and drops `license`.
- Today a vehicle shared with several of your licenses can switch license in place. That becomes a short "Also shared with: Other App" link list going to `/license/<other>/vehicles/:vehicleTokenId`.
- A vehicle not shared with this license shows the existing not-shared access state.
- `VehicleHeader` drops its `/vehicles` breadcrumb in favour of the layout's breadcrumb.
- Table row clicks (`VehicleDetailsTable`) go to `/license/:tokenId/vehicles/:vehicleTokenId`. The table needs the license tokenId as well as the clientId.

### Removed

- Sidebar Vehicles item (`getNavSections`), the home `vehicles` shortcut, the Overview tab, `OverviewQuickActions`, the old Vehicles tab component, `/license/vehicles/[clientId]` (page, layout, Header), `/vehicles` list, and `license/[tokenId]/details` and `configurator` routes (replaced by redirects).
- `VehicleDetailsTable`, `RenounceVehicleModal` and `LastSeenCell` move out of `license/vehicles/[clientId]` to live with the new Vehicles tab.

## Redirects (nothing old may 404)

| Old                                                     | New                                                                                                                                                                                           | How                                                                                                                  |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `/license/:id/details` (no tab, `overview`, `vehicles`) | `/license/:id/vehicles`                                                                                                                                                                       | `next.config.mjs` `redirects()` with `has: [{ type: 'query', key: 'tab' }]` rules, more specific ones first          |
| `/license/:id/details?tab=config`                       | `/license/:id/access`                                                                                                                                                                         | same                                                                                                                 |
| `/license/:id/details?tab=brand`                        | `/license/:id/branding`                                                                                                                                                                       | same                                                                                                                 |
| `/license/:id/configurator`                             | `/license/:id/sharing`                                                                                                                                                                        | same                                                                                                                 |
| `/license/:id/configurator/new`                         | `/license/:id/sharing/new`                                                                                                                                                                    | same                                                                                                                 |
| `/license/:id/configurator/:configId`                   | `/license/:id/sharing/:configId`                                                                                                                                                              | same                                                                                                                 |
| `/license/vehicles/:clientId`                           | `/license/<tokenId>/vehicles`                                                                                                                                                                 | a small resolver page: look up `developerLicense(by:{clientId})`, then `router.replace`; "license not found" if none |
| `/vehicles?license=<clientId>`                          | `/license/<tokenId>/vehicles`                                                                                                                                                                 | resolver page                                                                                                        |
| `/vehicles` (no license)                                | `/licenses`, or straight to that license if the user has exactly one                                                                                                                          | resolver page                                                                                                        |
| `/vehicles/:vehicleTokenId?license=<clientId>`          | `/license/<tokenId>/vehicles/:vehicleTokenId`                                                                                                                                                 | resolver page                                                                                                        |
| `/vehicles/:vehicleTokenId` (no license)                | under the first of the user's licenses the vehicle is shared with, using today's `eligible` logic; otherwise `/licenses` with a toast that the vehicle isn't shared with any of your licenses | resolver page                                                                                                        |
| `/explorer`, `/explorer/:tokenId`                       | point at the `/vehicles` resolvers (unchanged sources)                                                                                                                                        | existing rules                                                                                                       |

Use permanent redirects only for the static `next.config` rules. The resolvers are client redirects.

## Constraints

- **App Router only.** Wallet and crypto code stays client-side. Import modules, not folder barrels (`@/hooks`, `@/hoc`), so Branding and Sharing don't pull the wallet or vehicle stack (CLAUDE.md).
- **`authorizedRouteLayout('/license/[tokenId]')`** stays the guard. `src/i18n/messages.ts` `SECTION_MESSAGES['/license/[tokenId]']` gains `vehicles`. The `/license/vehicles` and `/vehicles` entries shrink to what the resolver pages read. `routeMessages.test` checks this.
- **`src/config/navigation.ts`:** `getPageTitle` regexes are replaced by the new routes. Tests: `__tests__/unit/config/navigation.test.ts`, `pageTitle.test.ts`, the configurator tests (`ListView`, `EditView`, `ConfigurationList*`) and `Menu.test.tsx`.
- **i18n:** new strings (tab labels, checklist, header stats hint, "Also shared with", resolver states, empty state) go into all five locales: en, es, ja, zh-Hans and zh-Hant. Match the existing glossary, including informal 你 in the console. zh-Hans and zh-Hant exist only on `feat/i18n-zh` (PR #353). Build on top of it once merged, or rebase onto it.
- **GraphQL:** queries live in `gql()` calls. Run `npm run compile` after adding or changing any. Never edit `src/gql/` by hand.
- **Owner-only actions** keep using `OwnerAction` and `useIsLicenseOwner` exactly as today.
- **Snapshots:** update intentionally (`npm run test:update-snap`) and review the diffs.

## Decided in discussion

- Vehicles live inside the license, and the sidebar Vehicles item goes.
- One route per tab with a shared layout.
- Return visits are often for branding and sharing links, so those tabs are one click from anywhere in the license. New licenses get a setup checklist.
- The checklist requires only a redirect URI and an API key. The sharing link step is optional. It shows on any license missing a required step, existing ones included, and returns if one is removed.

## My calls (correct any)

- Tab names and order: **Vehicles · Sharing links · Branding · Developer access**. "Sharing links" because the configurator's own copy calls them vehicle sharing links. "Developer access" because "Config" says nothing.
- The Overview tab is dropped. Its two numbers become header stats and its quick actions are removed.
- The checklist is for owners only, derives from data, and has no dismiss.
- "Create an API key" counts only signer-registry records of kind `API_KEY`, not the console-access key or member wallets.
- The simulator stays as it is today: owners, every network.
- Members without data access don't see the Vehicles tab and land on Sharing links.
- The in-place license switch on vehicle detail becomes "Also shared with" links.
- `/vehicles` with a single license goes straight to it.

## Left to the builder

- Sharing the license query between the layout and the tabs: a context from the layout, or relying on the `useIdentityQuery` cache.
- Exact markup and CSS of the header stats and checklist. Reuse the existing `license-header` and `license-tabs` styles, and keep the tab bar as links (`<Link>` with `aria-current`), not buttons.
- Loading and error states for the resolver pages.
- Whether `Usage` and the vehicle count stat become small header components or stay as they are, restyled.
