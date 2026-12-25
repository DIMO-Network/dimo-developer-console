import React, { Fragment, type FC } from 'react';
import classNames from 'classnames';

// A run of spaces, or a piece up to and with the dots, slashes and separators
// that end it. A hyphen ends nothing: _acme-challenge and -allow-destroy stay
// whole.
const PIECES = /\s+|[^\s./?&=,]+[./?&=,]*|[./?&=,]+/g;

interface Props {
  text: string;
  // What a piece longer than the line does: runs on, for a box that scrolls,
  // or breaks.
  long?: 'scroll' | 'break';
  className?: string;
}

/**
 * An address, a DNS value or a command, which wraps only between its pieces: a
 * break inside a word reads as a typo. Selecting it copies the text unchanged.
 */
export const BreakableText: FC<Props> = ({ text, long = 'scroll', className }) => (
  <span className={classNames('break-normal', className)}>
    {(text.match(PIECES) ?? []).map((piece, index, { length }) =>
      /^\s/.test(piece) ? (
        piece
      ) : (
        <Fragment key={index}>
          <span
            className={
              long === 'scroll'
                ? 'whitespace-nowrap'
                : 'inline-block max-w-full wrap-break-word'
            }
          >
            {piece}
          </span>
          {/* None at the end, where it would let a full stop start a line. */}
          {index < length - 1 && <wbr />}
        </Fragment>
      ),
    )}
  </span>
);
