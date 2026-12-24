import { FC } from 'react';
import { Control, UseFormRegister } from 'react-hook-form';
import { DynamicFormProps } from '@/app/license/[tokenId]/sharing/components/ConfigurationForm/types';
import { LegalLinksCard } from '@/app/license/[tokenId]/sharing/components/ConfigurationForm/SharedFields';

interface IFormProps {
  register: UseFormRegister<DynamicFormProps>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<DynamicFormProps, any>;
}

// Brand, the one login-only setting it had, is in Basics with the name.
export const LoginWithDimoConfiguration: FC<IFormProps> = ({ register }: IFormProps) => (
  <LegalLinksCard register={register} shownTo="users" />
);
