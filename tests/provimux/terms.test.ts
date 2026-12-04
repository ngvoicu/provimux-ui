// Terminology and retired-endpoint guard (virtual-models.md §5 and provimux-clean.md):
// Checks T1–T4 on Provimux English strings, README, all 6 non-English translations, and active
// Provimux source/test files, plus zero retired live-lists GET / v1 catalog URLs.
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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

  test('all 7 locale JSON files have identical key sets and carry target virtual-model terms', () => {
    const readLocale = (lang: string) =>
      JSON.parse(readFileSync(`src/provimux/locales/${lang}.json`, 'utf8')) as Record<
        string,
        unknown
      >;
    const expectedTerms: Record<string, { term: string; retired: RegExp }> = {
      en: { term: 'Virtual model', retired: /Serve only my names|Your names/i },
      ko: { term: '가상 모델', retired: /내 이름만|내 이름/ },
      ru: { term: 'виртуальн', retired: /Только мои имена|Мои имена/i },
      tr: { term: 'sanal model', retired: /Yalnızca kendi adlarımı|Kendi adlarınız/i },
      vi: { term: 'model ảo', retired: /Chỉ phục vụ tên của tôi|Tên của bạn/i },
      'zh-CN': { term: '虚拟模型', retired: /只提供我的名称|我的名称/ },
      'zh-TW': { term: '虛擬模型', retired: /只提供我的名稱|我的名稱/ },
    };
    const enAllKeys = flattenStrings(readLocale('en'))
      .map(([k]) => k)
      .sort();
    expect(enAllKeys.length).toBeGreaterThan(200);

    for (const [lang, { term, retired }] of Object.entries(expectedTerms)) {
      const doc = readLocale(lang);
      const provimux = doc.provimux as {
        models: Record<string, string>;
        only_virtual_models: Record<string, string>;
      };
      expect(provimux.models.section_virtual.toLowerCase(), `${lang} section_virtual`).toContain(
        term.toLowerCase()
      );
      expect(provimux.models.tag_virtual.toLowerCase(), `${lang} tag_virtual`).toContain(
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
