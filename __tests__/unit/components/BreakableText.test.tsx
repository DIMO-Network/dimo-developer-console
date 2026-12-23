import React from 'react';
import { render } from '@testing-library/react';
import { BreakableText } from '@/components/BreakableText';

const pieces = (text: string) => {
  const { container } = render(<BreakableText text={text} />);
  // What is selected and copied is the text itself.
  expect(container.textContent).toBe(text);
  return [...container.querySelectorAll('span > span')].map((el) => {
    expect(el).toHaveClass('whitespace-nowrap');
    return el.textContent;
  });
};

it.each([
  [
    '_acme-challenge.acme-fleet.node-delegation.net',
    ['_acme-challenge.', 'acme-fleet.', 'node-delegation.', 'net'],
  ],
  ['*.nodes.acme.com', ['*.', 'nodes.', 'acme.', 'com']],
  ['dimo-verify=q7Xk', ['dimo-verify=', 'q7Xk']],
  ['x.sh -allow-destroy  -id n', ['x.', 'sh', '-allow-destroy', '-id', 'n']],
  ['https://a.b/c?d=e&f=g', ['https://', 'a.', 'b/', 'c?', 'd=', 'e&', 'f=', 'g']],
  ['...x', ['...', 'x']],
  ['', []],
])('%s wraps only between its pieces', (text, expected) => {
  expect(pieces(text)).toEqual(expected);
});
