import { legacyCreateColumnHelper, LegacyColumnDef } from '@tanstack/react-table/legacy';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { shortDid } from '@/services/subjects/did';
import { LastSeenCell } from './LastSeenCell';

// Structural row type: satisfied by both GetVehiclesByClientId nodes and the
// GetVehicleForLicense vehicle.
export type VehicleRow = {
  tokenId: number;
  tokenDID: string;
  definition?: {
    make?: string | null;
    model?: string | null;
    year?: number | null;
  } | null;
  aftermarketDevice?: { manufacturer?: { name?: string | null } | null } | null;
  syntheticDevice?: { connection?: { name?: string | null } | null } | null;
};
const columnHelper = legacyCreateColumnHelper<VehicleRow>();

// Column headers and chips are built outside a component, so each one is a
// small component that reads its own text.
export const TEXT_KEYS = [
  'vehicleTable.columns.tokenDid',
  'vehicleTable.columns.mmy',
  'vehicleTable.simulated',
  'vehicleTable.columns.sources',
  'vehicleTable.columns.lastSeen',
] as const;

const Text = ({ id }: { id: (typeof TEXT_KEYS)[number] }) => {
  const t = useTranslations('license');
  return <>{t(id)}</>;
};

function ActionsCell({
  tokenId,
  onRenounce,
}: {
  tokenId: number;
  onRenounce: (tokenId: number) => void;
}) {
  const t = useTranslations('license');
  const [open, setOpen] = useState(false);

  return (
    <div className="relative flex justify-end" onClick={(e) => e.stopPropagation()}>
      <button
        className="flex size-8 items-center justify-center rounded-full text-body leading-none text-muted transition-colors hover:bg-control hover:text-ink"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={t('vehicleTable.rowActions')}
      >
        ⋯
      </button>
      {open && (
        <>
          {/* backdrop to close on outside click */}
          <div
            className="fixed inset-0 z-10"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
          />
          <div className="absolute right-0 top-full z-20 mt-1 min-w-[160px] rounded-control border border-outline bg-overlay p-1 shadow-float">
            <button
              className="w-full rounded-chip px-3 py-2 text-left text-body-sm text-negative transition-colors hover:bg-negative-soft"
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                onRenounce(tokenId);
              }}
            >
              {t('renounce.action')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export const buildColumns = (
  simulatedTokenIds: Set<number>,
  onRenounce: (tokenId: number) => void,
  opts: {
    showSources?: boolean;
    showLastSeen?: boolean;
    clientId: string;
    canRenounce?: boolean;
  } = {
    clientId: '',
  },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): LegacyColumnDef<VehicleRow, any>[] => [
  columnHelper.accessor('tokenDID', {
    header: () => <Text id="vehicleTable.columns.tokenDid" />,
    // The DID ends in the token ID, so phones show just that; the full DID is
    // on hover and on the vehicle page.
    cell: (i) => (
      <span className="whitespace-nowrap font-mono text-code">
        <span className="md:hidden" title={i.getValue()}>
          {i.row.original.tokenId}
        </span>
        <span className="hidden md:inline" title={i.getValue()}>
          {shortDid(i.getValue(), 6)}
        </span>
      </span>
    ),
  }),
  columnHelper.display({
    id: 'vehicleMMY',
    header: () => <Text id="vehicleTable.columns.mmy" />,
    cell: (info) => {
      const { tokenId, definition } = info.row.original;
      const isSimulated = simulatedTokenIds.has(tokenId);
      return (
        <span className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-2">
          <span className="break-normal">
            {definition?.make} {definition?.model} {definition?.year}
          </span>
          {isSimulated && (
            <span className="shrink-0 whitespace-nowrap rounded-chip bg-highest px-2 py-0.5 text-label text-muted">
              <Text id="vehicleTable.simulated" />
            </span>
          )}
        </span>
      );
    },
  }),
  ...(opts.showSources
    ? [
        columnHelper.display({
          id: 'sources',
          header: () => <Text id="vehicleTable.columns.sources" />,
          cell: (info) => {
            const { aftermarketDevice, syntheticDevice } = info.row.original;
            const names = [
              aftermarketDevice?.manufacturer?.name,
              syntheticDevice?.connection?.name,
            ].filter((n): n is string => !!n);
            if (!names.length) return <span className="text-muted">—</span>;
            return (
              <span className="flex flex-wrap gap-1">
                {names.map((n) => (
                  <span
                    key={n}
                    className="whitespace-nowrap rounded-chip bg-highest px-2 py-0.5 text-label text-muted"
                  >
                    {n}
                  </span>
                ))}
              </span>
            );
          },
        }),
      ]
    : []),
  ...(opts.showLastSeen
    ? [
        columnHelper.display({
          id: 'lastSeen',
          header: () => <Text id="vehicleTable.columns.lastSeen" />,
          cell: (info) => (
            <LastSeenCell asset={info.row.original.tokenDID} clientId={opts.clientId} />
          ),
        }),
      ]
    : []),
  // Renounce signs from the user's own wallet: owners only.
  ...(opts.canRenounce === false
    ? []
    : [
        columnHelper.display({
          id: 'actions',
          header: '',
          cell: (info) => (
            <ActionsCell tokenId={info.row.original.tokenId} onRenounce={onRenounce} />
          ),
        }),
      ]),
];

export const PAGE_SIZE = 10;
