import { FC } from 'react';
import { CopyButton, ICopyButtonProps } from '@/components/CopyButton/CopyButton';

import './CopyableRow.css';

interface IProps extends ICopyButtonProps {
  displayText?: string;
}

export const CopyableRow: FC<IProps> = ({ value, onCopySuccessMessage, displayText }) => {
  return (
    <div className={'copyable-row'}>
      {/* min-w-0 + break-all: keys, DIDs and addresses are one unbreakable
          word, and at a 16px minimum font they outgrow a 480px dialog. */}
      <p className={'min-w-0 break-all text-sm text-muted'}>{displayText ?? value}</p>
      <CopyButton value={value} onCopySuccessMessage={onCopySuccessMessage} />
    </div>
  );
};
