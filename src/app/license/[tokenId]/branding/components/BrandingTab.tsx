'use client';
import { Brand } from '@/app/license/[tokenId]/branding/components/Brand/Brand';
import { useLicenseShell } from '@/app/license/[tokenId]/components/LicenseShellContext';

export const BrandingTab = () => <Brand license={useLicenseShell().license} />;
