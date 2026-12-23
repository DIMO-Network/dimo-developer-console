/**
 * @jest-environment node
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  parse,
  TYPE,
  type MessageFormatElement,
} from '@formatjs/icu-messageformat-parser';

type Tree = { [key: string]: string | Tree };

const TRANSLATED = ['es', 'ja', 'zh-Hans', 'zh-Hant'] as const;

const read = (locale: string, area: string): Tree =>
  JSON.parse(
    readFileSync(join(process.cwd(), 'messages', locale, `${area}.json`), 'utf8'),
  );

const flatten = (tree: Tree, prefix = ''): Record<string, string> =>
  Object.entries(tree).reduce<Record<string, string>>((flat, [key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string'
      ? { ...flat, [path]: value }
      : { ...flat, ...flatten(value, path) };
  }, {});

const messages = (locale: string, area: string) => flatten(read(locale, area));

const underPrefix = (flat: Record<string, string>, prefix: string) =>
  Object.keys(flat).filter((key) => key === prefix || key.startsWith(`${prefix}.`));

const KEYS: Record<string, string[]> = {
  license: ['shell', 'setup', 'vehiclesTab.emptyBeforeSetup'],
  vehicles: [
    'header.alsoSharedWith',
    'redirect',
    'accessNotice.notSharedTitleThis',
    'accessNotice.notSharedBodyThis',
  ],
  configurator: ['form.connection.goToConfigTab', 'form.connection.noRedirectUri'],
  common: [
    'navigation.items.nodes',
    'navigation.pageTitles.nodes',
    'navigation.pageTitles.newNode',
    'navigation.pageTitles.node',
  ],
  nodes: [
    'metadata',
    'unavailable',
    'list',
    'choose',
    'managed',
    'byo',
    'form',
    'wizard',
    'records',
    'connect',
    'gcp',
    'progress',
    'failed',
    'detail',
    'connectVehicles',
    'updates',
    'channel',
    'maintenance',
    'notices',
    'support',
    'cloudAccess',
    'delete',
    'retire',
    'paused',
    'retired',
    'state',
    'managedState',
    'hostnameState',
    'recordStatus',
    'services',
    'steps',
    'regions',
    'validation',
    'errors',
    'refusal',
  ],
};

const listed = (area: string) => {
  const en = messages('en', area);
  return KEYS[area].flatMap((prefix) => underPrefix(en, prefix));
};

// Values that are legitimately identical to English in a locale (for example
// text that is only placeholders), keyed by locale then full key.
const SAME_AS_EN: Record<string, string[]> = {
  // Two US states keep their names in Spanish.
  'es': ['nodes.regions.us-central1', 'nodes.regions.us-east-2'],
  'ja': [],
  'zh-Hans': [],
  'zh-Hant': [],
};

interface Shape {
  args: string[];
  plurals: Record<string, string[]>;
}

const collect = (elements: MessageFormatElement[], shape: Shape) => {
  for (const element of elements) {
    if (element.type === TYPE.literal) continue;
    if ('value' in element) shape.args.push(element.value);
    if (element.type === TYPE.plural) {
      shape.plurals[element.value] = Object.keys(element.options).sort();
      Object.values(element.options).forEach((o) => collect(o.value, shape));
    }
    if (element.type === TYPE.tag) collect(element.children, shape);
  }
};

const shapeOf = (message: string): Shape => {
  const shape: Shape = { args: [], plurals: {} };
  collect(parse(message), shape);
  shape.args = [...new Set(shape.args)].sort();
  return shape;
};

describe.each(Object.keys(KEYS))('new copy in %s', (area) => {
  const en = messages('en', area);
  const keys = listed(area);

  it('lists keys', () => expect(keys.length).toBeGreaterThan(0));

  describe.each(TRANSLATED)('%s', (locale) => {
    const other = messages(locale, area);

    it.each(keys)('%s exists', (key) => {
      expect(other[key]).toEqual(expect.any(String));
    });

    it.each(keys)('%s is translated, not the English text', (key) => {
      if (SAME_AS_EN[locale].includes(`${area}.${key}`)) return;
      expect(other[key]).not.toBe(en[key]);
    });

    it.each(keys)('%s keeps the placeholders and plural arguments', (key) => {
      const expected = shapeOf(en[key]);
      const actual = shapeOf(other[key]);
      expect(actual.args).toEqual(expected.args);
      expect(Object.keys(actual.plurals)).toEqual(Object.keys(expected.plurals));
      Object.values(actual.plurals).forEach((branches) =>
        expect(branches).toContain('other'),
      );
    });
  });
});

it('lists every part of the nodes copy', () => {
  expect(KEYS.nodes.slice().sort()).toEqual(Object.keys(read('en', 'nodes')).sort());
});

describe('plural branches per locale', () => {
  const countKeys = ['shell.stats.vehicles', 'shell.stats.credits'];
  const forms: Record<string, string[]> = {
    'es': ['one', 'other'],
    'ja': ['other'],
    'zh-Hans': ['other'],
    'zh-Hant': ['other'],
  };

  it.each(TRANSLATED.flatMap((locale) => countKeys.map((key) => [locale, key])))(
    '%s %s',
    (locale, key) => {
      const { plurals } = shapeOf(messages(locale, 'license')[key]);
      expect(Object.values(plurals)).toEqual([forms[locale].slice().sort()]);
    },
  );
});
