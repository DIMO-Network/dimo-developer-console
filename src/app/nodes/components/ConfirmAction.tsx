'use client';

import React, { useState, type FC } from 'react';
import { Button, type ButtonVariant } from '@/components/Button/Button';
import { DeleteConfirmationModal } from '@/components/DeleteConfirmationModal';

interface Props {
  label: string;
  title: string;
  // What it does, read before the confirm button.
  subtitle: string;
  // What the button in the modal does; "Confirm" when its title says enough.
  confirmLabel?: string;
  // What the other one does; "Cancel" where that can't be mistaken.
  cancelLabel?: string;
  variant?: ButtonVariant;
  // Rejects with the error to show; the modal closes when it resolves.
  onConfirm: () => Promise<unknown>;
  // The error in words, or null to close the modal: the page shows it itself.
  errorText: (error: unknown) => string | null;
}

/** A button that asks first. */
export const ConfirmAction: FC<Props> = ({
  label,
  title,
  subtitle,
  confirmLabel,
  cancelLabel,
  variant = 'secondary',
  onConfirm,
  errorText,
}) => {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setError(null);
    try {
      await onConfirm();
      setOpen(false);
    } catch (thrown) {
      const message = errorText(thrown);
      setError(message);
      if (message === null) setOpen(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant={variant}
        className="w-fit"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        {label}
      </Button>
      <DeleteConfirmationModal
        isOpen={open}
        title={title}
        subtitle={subtitle}
        confirmLabel={confirmLabel}
        cancelLabel={cancelLabel}
        error={error}
        onConfirm={confirm}
        onCancel={() => setOpen(false)}
      />
    </>
  );
};
