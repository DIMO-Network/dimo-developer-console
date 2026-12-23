import { FC } from 'react';
import classNames from 'classnames';
import { BreakableText } from '@/components/BreakableText';
import { CopyButton, ICopyButtonProps } from '@/components/CopyButton/CopyButton';

import './CopyableRow.css';

interface IProps extends ICopyButtonProps {
  displayText?: string;
  // Wraps between the pieces of an address or a command, not inside a word.
  breakable?: boolean;
  // Lets whoever has it act for the user: Session Replay leaves the row out.
  secret?: boolean;
}

export const CopyableRow: FC<IProps> = ({
  value,
  onCopySuccessMessage,
  displayText,
  breakable = false,
  secret = false,
}) => {
  const text = displayText ?? value;
  return (
    <div className={classNames('copyable-row', secret && 'sentry-block')}>
      {/* min-w-0 + break-all: keys, DIDs and addresses are one unbreakable
          word, and at a 16px minimum font they outgrow a 480px dialog. */}
      <p className={classNames('min-w-0 text-sm text-muted', !breakable && 'break-all')}>
        {breakable ? <BreakableText text={text} long="break" /> : text}
      </p>
      <CopyButton value={value} onCopySuccessMessage={onCopySuccessMessage} />
    </div>
  );
};
