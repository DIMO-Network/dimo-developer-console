import React, { type FC } from 'react';
import { ArrowPathIcon } from '@heroicons/react/24/outline';

/** Something is going on; the words beside it say what. */
export const Spinner: FC = () => (
  <ArrowPathIcon
    aria-hidden="true"
    className="size-4 shrink-0 animate-spin text-muted motion-reduce:animate-none"
  />
);
