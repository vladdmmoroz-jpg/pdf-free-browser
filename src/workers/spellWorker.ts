import nspell from 'nspell';
import {
  RU_TECH_WHITELIST,
  checkBasicSpellingRules,
  mergeNonOverlappingIssues,
  preserveCase,
  type SpellLang,
  type TextIssue,
} from '../utils/spellingRules';

type SpellInstance = ReturnType<typeof nspell>;

interface WorkerRequest {
  id: number;
  type: 'warmup' | 'check';
  lang: SpellLang;
  baseUrl: string;
  text?: string;
  customWords?: string[];
}

interface WorkerResponse {
  id: number;
  type: 'ready' | 'result' | 'error';
  lang: SpellLang;
  issues?: TextIssue[];
  error?: string;
}

const cache = new Map<SpellLang, Promise<SpellInstance>>();

function loadDictionary(lang: SpellLang, baseUrl: string): Promise<SpellInstance> {
  const existing = cache.get(lang);
  if (existing) return existing;

  const task = (async () => {
    const cleanBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    const [affRes, dicRes] = await Promise.all([
      fetch(`${cleanBase}dictionaries/${lang}.aff`),
      fetch(`${cleanBase}dictionaries/${lang}.dic`),
    ]);
    if (!affRes.ok || !dicRes.ok) {
      throw new Error(`Не удалось загрузить словарь (${lang})`);
    }
    const [aff, dic] = await Promise.all([affRes.text(), dicRes.text()]);
    const instance = nspell({aff, dic});
    if (lang === 'ru') {
      for (const word of RU_TECH_WHITELIST) {
        instance.add(word);
      }
    }
    return instance;
  })();

  cache.set(lang, task);
  task.catch(() => {
    cache.delete(lang);
  });
  return task;
}

const RU_PHONETIC_SWAPS: Array<[string, string]> = [
  ['а', 'о'],
  ['о', 'а'],
  ['е', 'и'],
  ['и', 'е'],
  ['з', 'с'],
  ['с', 'з'],
  ['д', 'т'],
  ['т', 'д'],
  ['б', 'п'],
  ['п', 'б'],
  ['г', 'к'],
  ['к', 'г'],
  ['в', 'ф'],
  ['ф', 'в'],
];

function getPhoneticCandidates(word: string, spell: SpellInstance): string[] {
  const lower = word.toLocaleLowerCase('ru-RU');
  const found: string[] = [];
  for (let i = 0; i < lower.length; i++) {
    const ch = lower[i];
    for (const [from, to] of RU_PHONETIC_SWAPS) {
      if (ch === from) {
        const candidate = lower.slice(0, i) + to + lower.slice(i + 1);
        if (spell.correct(candidate) && !found.includes(candidate)) {
          found.push(candidate);
        }
      }
    }
  }
  return found;
}

function checkWithDictionary(
  text: string,
  lang: SpellLang,
  spell: SpellInstance,
  customSet: Set<string>,
): TextIssue[] {
  const baseIssues = checkBasicSpellingRules(text, lang, customSet);
  const covered = baseIssues.map((i) => [i.start, i.end] as const);

  const isCovered = (start: number, end: number) =>
    covered.some(([s, e]) => start < e && end > s);

  const wordRe =
    lang === 'ru'
      ? /[а-яёА-ЯЁ]+(?:-[а-яёА-ЯЁ]+)*/g
      : /[a-zA-Z]+(?:'[a-zA-Z]+)*/g;

  const dictIssues: TextIssue[] = [];
  const suggestionMemo = new Map<string, string[]>();
  let seq = 0;
  let match: RegExpExecArray | null;

  while ((match = wordRe.exec(text)) !== null) {
    const word = match[0];
    const start = match.index;
    const end = start + word.length;

    if (word.length < 2 || isCovered(start, end)) continue;

    // Ignore ALL-CAPS acronyms (PDF, ГОСТ, СССР, HTML)
    if (
      word.length <= 6 &&
      word === word.toLocaleUpperCase('ru-RU') &&
      word !== word.toLocaleLowerCase('ru-RU')
    ) {
      continue;
    }

    const lower = word.toLocaleLowerCase('ru-RU');
    if (customSet.has(lower)) continue;

    // Check both original casing and lowercase (handles sentence-start capitalization cleanly)
    if (spell.correct(word) || spell.correct(lower)) continue;

    // Also allow hyphenated words when both parts are valid Russian words
    if (word.includes('-')) {
      const parts = lower.split('-').filter(Boolean);
      if (parts.length > 1 && parts.every((p) => spell.correct(p) || customSet.has(p))) {
        continue;
      }
    }

    let suggestions = suggestionMemo.get(lower);
    if (!suggestions) {
      const phonetic = lang === 'ru' ? getPhoneticCandidates(lower, spell) : [];
      const raw = spell.suggest(lower).slice(0, 5);
      const merged: string[] = [];
      for (const s of [...phonetic, ...raw]) {
        if (!merged.includes(s)) merged.push(s);
        if (merged.length >= 5) break;
      }
      suggestions = merged;
      suggestionMemo.set(lower, suggestions);
    }

    dictIssues.push({
      id: `dict-${seq++}-${start}`,
      kind: 'spelling',
      start,
      end,
      original: word,
      suggestions: suggestions.map((s) => preserveCase(word, s)),
      message:
        suggestions.length > 0
          ? `Орфографическая ошибка в слове «${word}»`
          : `Слово «${word}» не найдено в словаре`,
      rule: 'hunspell-dict',
    });

    // Guard against huge pasted texts with hundreds of unknown tokens
    if (dictIssues.length >= 120) break;
  }

  return mergeNonOverlappingIssues([...baseIssues, ...dictIssues]);
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    const spell = await loadDictionary(req.lang, req.baseUrl);
    if (req.type === 'warmup') {
      const res: WorkerResponse = {id: req.id, type: 'ready', lang: req.lang};
      self.postMessage(res);
      return;
    }

    const customSet = new Set((req.customWords ?? []).map((w) => w.toLocaleLowerCase('ru-RU')));
    const issues = checkWithDictionary(req.text ?? '', req.lang, spell, customSet);
    const res: WorkerResponse = {id: req.id, type: 'result', lang: req.lang, issues};
    self.postMessage(res);
  } catch (err) {
    const res: WorkerResponse = {
      id: req.id,
      type: 'error',
      lang: req.lang,
      error: err instanceof Error ? err.message : 'Ошибка проверки орфографии',
    };
    self.postMessage(res);
  }
};
