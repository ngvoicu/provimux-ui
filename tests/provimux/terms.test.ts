// Terminology and retired-endpoint guard (virtual-models.md §5 and provimux-clean.md):
// Checks T1–T4 on Provimux English strings, README, all 6 non-English translations, and active
// Provimux source/test files, plus zero retired live-lists GET / v1 catalog URLs.
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pluralCategories } from '../helpers/pluralCategories';

/** T1: retired virtual-models API/config identifiers and endpoints. */
const T1_PATTERN =
  /only[-_]my[-_]names|onlymynames|OnlyMyNames|\/provimux\/names\b|provimuxApi\.names\b/i;

/** Retired live-lists GET endpoint and forbidden v1/site catalog URLs. */
const RETIRED_TRANSPORT_PATTERN =
  /\/provimux\/live-lists\b|PROVIMUX_PATHS\.liveLists\b|provimuxApi\.liveLists\b|readLiveLists\b|include=accounts|include=entries|figures\.json|\/api\/v1\/entries|providers\.dev\/api\/v2\/readings/;

/** T2: retired English copy phrases. */
const T2_PATTERN =
  /\b(Serve only my names|Your names|Your name|New name|Remove this name|not one of your names|isn't one of your names|is one of your names|names of your own|no names of your own|13 of yours|of them yours)\b/i;

/** T3: retired "pool" noun/verb in Provimux user-facing copy. */
const T3_PATTERN = /\bpools?\b|\bpooling\b/i;

/** T4: retired "alias" in Provimux user-facing copy outside backticks/code blocks. */
const T4_PATTERN = /\balias(?:es|ed)?\b/i;

const stripCode = (markdown: string): string =>
  markdown.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '');

function flattenStrings(value: unknown, prefix = ''): Array<[string, string]> {
  if (typeof value === 'string') return [[prefix, value]];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => flattenStrings(item, `${prefix}[${index}]`));
  }
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      flattenStrings(child, prefix ? `${prefix}.${key}` : key)
    );
  }
  return [];
}

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

describe('terminology and retired-endpoint rules (T1–T4)', () => {
  test('self-test: sample lines with retired terms fail each matcher', () => {
    expect(T1_PATTERN.test('PUT /config/models/only-my-names')).toBe(true);
    expect(T1_PATTERN.test('GET /provimux/names')).toBe(true);
    expect(RETIRED_TRANSPORT_PATTERN.test('GET /provimux/live-lists')).toBe(true);
    expect(RETIRED_TRANSPORT_PATTERN.test('https://providers.dev/api/v2/readings')).toBe(true);
    expect(T2_PATTERN.test('Serve only my names')).toBe(true);
    expect(T2_PATTERN.test('Your names')).toBe(true);
    expect(T3_PATTERN.test('a model pool')).toBe(true);
    expect(T4_PATTERN.test(stripCode('Set an alias for this model'))).toBe(true);
    expect(T4_PATTERN.test(stripCode('Writes `oauth.model-alias`'))).toBe(false);
  });

  test('English provimux locale strings satisfy T1–T4', () => {
    const en = JSON.parse(readFileSync('src/provimux/locales/en.json', 'utf8')) as {
      provimux: Record<string, unknown>;
    };
    const hits: string[] = [];
    for (const [key, text] of flattenStrings(en.provimux, 'provimux')) {
      for (const [label, pattern] of [
        ['T1', T1_PATTERN],
        ['T2', T2_PATTERN],
        ['T3', T3_PATTERN],
        ['T4', T4_PATTERN],
      ] as const) {
        if (pattern.test(text)) hits.push(`${label} ${key}: ${text}`);
      }
    }
    expect(hits).toEqual([]);
  });

  test('.github/README.md satisfies T1–T4 (allowing T4 inside code spans)', () => {
    const readme = readFileSync('.github/README.md', 'utf8');
    const prose = stripCode(readme);
    expect(T1_PATTERN.test(readme)).toBe(false);
    expect(RETIRED_TRANSPORT_PATTERN.test(readme)).toBe(false);
    expect(T2_PATTERN.test(prose)).toBe(false);
    expect(T3_PATTERN.test(prose)).toBe(false);
    expect(T4_PATTERN.test(prose)).toBe(false);
  });

  test('all 7 locale JSON files have strict key-set, CLDR plural, placeholder parity and carry target virtual-model terms', () => {
    const readLocale = (lang: string) =>
      JSON.parse(readFileSync(`src/provimux/locales/${lang}.json`, 'utf8')) as Record<
        string,
        unknown
      >;
    const flattenLeaves = (value: unknown, prefix = ''): Map<string, string> => {
      const out = new Map<string, string>();
      if (typeof value === 'string') {
        out.set(prefix, value);
        return out;
      }
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
          const next = prefix ? `${prefix}.${key}` : key;
          for (const [leafKey, leafVal] of flattenLeaves(child, next)) {
            out.set(leafKey, leafVal);
          }
        }
        return out;
      }
      throw new Error(`Non-string leaf at ${prefix}: ${typeof value}`);
    };
    const placeholdersOf = (text: string): string[] =>
      [...text.matchAll(/\{\{([^}]+)\}\}/g)].map((m) => m[1]).sort();

    const expectedTerms: Record<
      string,
      { term: string; retired: RegExp; plurals: readonly string[] }
    > = {
      en: {
        term: 'Virtual model',
        retired: /Serve only my names|Your names/i,
        plurals: ['one', 'other'],
      },
      ko: { term: '가상 모델', retired: /내 이름만|내 이름/, plurals: ['other'] },
      ru: {
        term: 'виртуальн',
        retired: /Только мои имена|Мои имена/i,
        plurals: ['one', 'few', 'many', 'other'],
      },
      tr: {
        term: 'sanal model',
        retired: /Yalnızca kendi adlarımı|Kendi adlarınız/i,
        plurals: ['one', 'other'],
      },
      vi: {
        term: 'model ảo',
        retired: /Chỉ phục vụ tên của tôi|Tên của bạn/i,
        plurals: ['one', 'other'],
      },
      'zh-CN': { term: '虚拟模型', retired: /只提供我的名称|我的名称/, plurals: ['other'] },
      'zh-TW': { term: '虛擬模型', retired: /只提供我的名稱|我的名稱/, plurals: ['other'] },
    };

    const enDoc = readLocale('en');
    const enLeaves = flattenLeaves(enDoc);
    expect(enLeaves.size).toBeGreaterThan(200);

    // A stem is pluralized iff English defines both `{stem}_one` and `{stem}_other`.
    // Keys like `provimux.version_line_other`, `provimux.routes.budget_zero`,
    // `provimux.live.hint.http_other`, and `provimux.savings.basis.range_one` are ordinary keys.
    const pluralStems = new Set<string>();
    for (const key of enLeaves.keys()) {
      if (key.endsWith('_one') && enLeaves.has(`${key.slice(0, -4)}_other`)) {
        pluralStems.add(key.slice(0, -4));
      }
    }
    const ordinaryKeys = [...enLeaves.keys()].filter((key) => {
      if (key.endsWith('_one') && pluralStems.has(key.slice(0, -4))) return false;
      if (key.endsWith('_other') && pluralStems.has(key.slice(0, -6))) return false;
      return true;
    });

    for (const [lang, { term, retired, plurals }] of Object.entries(expectedTerms)) {
      expect([...pluralCategories(lang)].sort(), `${lang} CLDR plural categories`).toEqual(
        [...plurals].sort()
      );

      const doc = readLocale(lang);
      const leaves = flattenLeaves(doc);

      const expectedKeys = new Set<string>(ordinaryKeys);
      for (const stem of pluralStems) {
        for (const cat of plurals) expectedKeys.add(`${stem}_${cat}`);
      }

      const missing = [...expectedKeys].filter((k) => !leaves.has(k)).sort();
      const extra = [...leaves.keys()].filter((k) => !expectedKeys.has(k)).sort();
      expect(missing, `${lang} missing keys`).toEqual([]);
      expect(extra, `${lang} extra/orphan keys`).toEqual([]);

      const emptyValues: string[] = [];
      const placeholderMismatches: string[] = [];
      for (const [key, text] of leaves) {
        if (!text.trim()) emptyValues.push(key);
        const pluralBase = key.replace(/_(zero|one|two|few|many|other)$/, '');
        const enRef = enLeaves.get(key) ?? enLeaves.get(`${pluralBase}_other`);
        expect(enRef, `${lang} English reference for ${key}`).toBeDefined();
        const gotPh = placeholdersOf(text);
        const wantPh = placeholdersOf(enRef!);
        if (gotPh.join('|') !== wantPh.join('|')) {
          placeholderMismatches.push(`${key}: got [${gotPh.join(', ')}], want [${wantPh.join(', ')}]`);
        }
      }
      expect(emptyValues, `${lang} empty values`).toEqual([]);
      expect(placeholderMismatches, `${lang} placeholder mismatches`).toEqual([]);

      const provimux = doc.provimux as {
        aliases: Record<string, string>;
        models: Record<string, string>;
        only_virtual_models: Record<string, string>;
      };
      expect(provimux.models.section_virtual.toLowerCase(), `${lang} section_virtual`).toContain(
        term.toLowerCase()
      );
      expect(provimux.models.tag_virtual.toLowerCase(), `${lang} tag_virtual`).toContain(
        term.toLowerCase()
      );
      // The same navigation prompt protects edits in both the virtual model and exclusion sheets.
      expect(provimux.aliases.unsaved_message.toLowerCase(), `${lang} leave prompt`).not.toContain(
        term.toLowerCase()
      );
      expect(
        provimux.only_virtual_models.title.toLowerCase(),
        `${lang} only_virtual_models.title`
      ).toContain(term.toLowerCase());
      const joined = flattenStrings(provimux)
        .map(([, v]) => v)
        .join('\n');
      expect(retired.test(joined), `${lang} retired phrasing`).toBe(false);
    }
  });

  test('active src/provimux and tests/provimux files carry zero T1 or retired transport references', () => {
    const files = [...walkFiles('src/provimux'), ...walkFiles('tests/provimux')].filter(
      (file) =>
        (file.endsWith('.ts') ||
          file.endsWith('.tsx') ||
          file.endsWith('.json') ||
          file.endsWith('.yaml')) &&
        !file.endsWith('tests/provimux/terms.test.ts')
    );
    const hits: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      if (T1_PATTERN.test(text)) hits.push(`T1 ${file}`);
      if (RETIRED_TRANSPORT_PATTERN.test(text)) hits.push(`RETIRED_TRANSPORT ${file}`);
    }
    expect(hits).toEqual([]);
  });
});
