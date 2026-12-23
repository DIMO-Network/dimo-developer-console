/**
 * @jest-environment node
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { LOCALES } from '@/i18n/locale';

type Tree = { [key: string]: string | Tree };

const flatten = (tree: Tree, prefix = ''): [string, string][] =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [[`${prefix}${key}`, value] as [string, string]]
      : flatten(value, `${prefix}${key}.`),
  );

const PRICE =
  /[$€¥£]|USD|EUR|\bprice\b|per month|\/mo\b|billed|precio|料金|価格|价格|價格|每月|月額/i;

describe.each(LOCALES)('nodes copy in %s', (locale) => {
  const messages = flatten(
    JSON.parse(
      readFileSync(join(process.cwd(), 'messages', locale, 'nodes.json'), 'utf8'),
    ) as Tree,
  );
  const matching = (pattern: RegExp) =>
    messages.filter(([, value]) => pattern.test(value)).map(([key]) => key);

  it('names no price', () => expect(matching(PRICE)).toEqual([]));

  it("names no address of DIMO's own services", () =>
    expect(matching(/dimo\.xyz/i)).toEqual([]));

  // A customer may run their own DNS there, so help with their records may.
  it('mentions Cloudflare only about the customer’s own DNS', () =>
    expect(
      matching(/cloudflare/i).filter((key) => !/^(byo|records)\./.test(key)),
    ).toEqual([]));
});
