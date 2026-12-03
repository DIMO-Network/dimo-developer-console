import { Suspense } from 'react';
import { VehicleRedirect } from '../components/VehicleRedirect';

export default async function VehicleDetailPage({
  params,
}: {
  params: Promise<{ tokenId: string }>;
}) {
  const { tokenId } = await params;
  return (
    <Suspense fallback={null}>
      <VehicleRedirect tokenId={tokenId} />
    </Suspense>
  );
}
