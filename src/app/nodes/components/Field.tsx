'use client';

import React, {
  cloneElement,
  useId,
  type FC,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Label } from '@/components/Label';
import { TextError } from '@/components/TextError';
import { Hint } from './ui';

// A labelled control with its error and help. Both are outside the label, so a
// screen reader reads them as the control's description, not as its name.
export const Field: FC<{
  label: string;
  error?: string;
  help?: ReactNode;
  children: ReactElement<{ 'aria-describedby'?: string }>;
}> = ({ label, error, help, children }) => {
  const id = useId();
  const describedBy = [error && `${id}-error`, help && `${id}-help`].filter(Boolean);
  return (
    <div className="flex flex-col gap-1.5">
      <Label>
        {label}
        {cloneElement(children, {
          'aria-describedby': describedBy.join(' ') || undefined,
        })}
      </Label>
      {/* Always there: a screen reader announces only what changes inside. */}
      <div id={`${id}-error`} aria-live="polite" className="flex empty:hidden">
        {error && <TextError errorMessage={error} />}
      </div>
      {help && (
        <div id={`${id}-help`}>
          <Hint>{help}</Hint>
        </div>
      )}
    </div>
  );
};
