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
    'create',
    'wizard',
    'records',
    'runner',
    'connect',
    'awsSteps',
    'gcp',
    'progress',
    'failed',
    'stateMessage',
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

/** What is wrong with one translated message, in words; nothing when it is right. */
const problems = (locale: string, key: string, en: string, other?: string): string[] => {
  if (typeof other !== 'string') return [`${key}: missing`];
  const expected = shapeOf(en);
  const actual = shapeOf(other);
  const plurals = Object.keys(expected.plurals).join();
  return [
    other === en && !SAME_AS_EN[locale].includes(key) && 'still the English text',
    actual.args.join() !== expected.args.join() &&
      `has {${actual.args.join()}}, not {${expected.args.join()}}`,
    Object.keys(actual.plurals).join() !== plurals && `needs the plurals {${plurals}}`,
    Object.values(actual.plurals).some((branches) => !branches.includes('other')) &&
      'has a plural without "other"',
  ].flatMap((problem) => (problem ? [`${key}: ${problem}`] : []));
};

// One test per language: a failure lists every message to fix, by its key.
it.each(TRANSLATED)('the new copy is complete in %s', (locale) => {
  const found = Object.keys(KEYS).flatMap((area) => {
    const en = messages('en', area);
    const other = messages(locale, area);
    return listed(area).flatMap((key) =>
      problems(locale, `${area}.${key}`, en[key], other[key]),
    );
  });
  expect(found).toEqual([]);
});

it.each(Object.keys(KEYS))('finds new copy in %s', (area) => {
  expect(listed(area).length).toBeGreaterThan(0);
});

it('names each problem of a message', () => {
  const EN = '{count, plural, one {# car} other {# cars}} at {place}';
  expect(problems('es', 'a.b', EN)).toEqual(['a.b: missing']);
  expect(problems('es', 'a.b', EN, EN)).toEqual(['a.b: still the English text']);
  expect(problems('es', 'a.b', EN, '{count} coches en {lugar}')).toEqual([
    'a.b: has {count,lugar}, not {count,place}',
    'a.b: needs the plurals {count}',
  ]);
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
