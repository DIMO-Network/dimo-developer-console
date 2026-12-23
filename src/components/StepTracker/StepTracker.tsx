import React, { type FC } from 'react';
import clsx from 'classnames';
import { CheckIcon } from '@/components/Icons';

interface Props {
  steps: string[];
  // Index of the step being done now; the ones before it are done.
  current: number;
}

// The steps of a multi-page form, in a side card.
export const StepTracker: FC<Props> = ({ steps, current }) => (
  <div className={'flex flex-col gap-4 p-4 bg-card rounded-card'}>
    <ol className={'space-y-4'}>
      {steps.map((title, index) => (
        <StepRow
          key={index}
          index={index}
          title={title}
          isActive={index === current}
          isComplete={index < current}
        />
      ))}
    </ol>
  </div>
);

const StepRow = ({
  index,
  title,
  isActive,
  isComplete,
}: {
  index: number;
  title: string;
  isActive: boolean;
  isComplete: boolean;
}) => {
  return (
    <li
      aria-current={isActive ? 'step' : undefined}
      className={clsx(
        'flex flex-row items-center gap-2 text-body-sm',
        isActive ? 'font-semibold text-ink' : isComplete ? 'text-fg' : 'text-muted',
      )}
    >
      {isComplete ? (
        <div className={'flex h-5 w-5 shrink-0 items-center justify-center'}>
          <CheckIcon />
        </div>
      ) : (
        <div
          className={clsx(
            'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-label',
            isActive
              ? 'bg-selected-bg text-selected-fg'
              : 'border border-control-border text-muted',
          )}
        >
          {index + 1}
        </div>
      )}
      <p>{title}</p>
    </li>
  );
};
