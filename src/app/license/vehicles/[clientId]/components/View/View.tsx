'use client';

import { Section, SectionHeader } from '@/components/Section';
import { VehicleDetailsTable } from '@/app/license/[tokenId]/vehicles/components/VehicleDetailsTable';
import { use } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { gql } from '@/gql';
import { useIdentityQuery } from '@/hooks/useIdentityQuery';
import { Title } from '@/components/Title';
import configuration from '@/config';
import Link from 'next/link';
import { MAKES } from '@/app/app/list/components/VehicleSimulator/constants';
import { VEHICLES_BY_CLIENT_ID } from '@/app/license/[tokenId]/vehicles/components/VehicleDetailsTable';

const IS_TESTNET = configuration.CONTRACT_NETWORK === BigInt(80_002);
const SIMULATOR_MAKE_LABELS = new Set(MAKES.map((m) => m.label));

const DEVELOPER_LICENSE_VEHICLE_DETAILS = gql(`
  query DeveloperLicenseVehiclesQuery($clientId: Address!) {
    developerLicense(by: { clientId: $clientId }) {
      tokenId
    }
    vehicles(first: 0, filterBy: { privileged: $clientId }) {
      totalCount
    }
  }
`);

export const View = ({ params }: { params: Promise<{ clientId: string }> }) => {
  const { clientId } = use(params);
  const t = useTranslations('license');
  const format = useFormatter();
  const { data } = useIdentityQuery(DEVELOPER_LICENSE_VEHICLE_DETAILS, {
    variables: { clientId },
  });
  const { data: defsData } = useIdentityQuery(VEHICLES_BY_CLIENT_ID, {
    variables: { clientId, first: 100 },
    skip: !IS_TESTNET,
  });

  const totalCount = data?.vehicles.totalCount ?? 0;
  const testVehicleCount = IS_TESTNET
    ? (defsData?.vehicles.nodes.filter(
        (v) => v.definition?.make && SIMULATOR_MAKE_LABELS.has(v.definition.make),
      ).length ?? 0)
    : 0;

  return (
    <div className={'flex flex-col gap-6'}>
      <nav className="mb-2 flex items-center gap-1.5 text-label text-muted">
        <Link href="/licenses" className="transition-colors hover:text-ink">
          {t('breadcrumbLicenses')}
        </Link>
        <span>/</span>
        <span className="text-ink">{t('vehicles.breadcrumbVehicles')}</span>
      </nav>
      <Section>
        <div className={'flex flex-row items-center gap-2.5 pb-4 md:pb-0'}>
          <Title className={'text-metric'}>{format.number(totalCount)}</Title>
          <p className={'text-card-title font-normal text-muted'}>
            {t('vehicles.connectedVehicles')}
            {testVehicleCount > 0 && (
              <span className={'ml-1.5 text-body-sm'}>
                {t('vehicles.testVehicles', { count: testVehicleCount })}
              </span>
            )}
          </p>
        </div>
      </Section>
      <Section>
        <SectionHeader title={t('vehicles.vehicleDetails')} />
        {data?.developerLicense && (
          <VehicleDetailsTable
            clientId={clientId}
            licenseTokenId={data.developerLicense.tokenId}
          />
        )}
      </Section>
    </div>
  );
};
