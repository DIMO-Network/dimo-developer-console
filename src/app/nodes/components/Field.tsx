'use client';

import React, { type FC, type PropsWithChildren, type ReactNode } from 'react';
import { Label } from '@/components/Label';
import { TextError } from '@/components/TextError';
import { Hint } from './ui';

// A labelled control with its error and help. The help is outside the label,
// so a screen reader doesn't read it as the control's name.
export const Field: FC<
  PropsWithChildren<{ label: string; error?: string; help?: ReactNode }>
> = ({ label, error, help, children }) => (
  <div className="flex flex-col gap-1.5">
    <Label>
      {label}
      {children}
    </Label>
    {error && <TextError errorMessage={error} />}
    {help && <Hint>{help}</Hint>}
  </div>
);
