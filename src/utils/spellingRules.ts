export type SpellLang = 'ru' | 'en';

export type IssueKind = 'spelling' | 'added' | 'error' | 'case' | 'yo';

export interface TextIssue {
  id: string;
  kind: IssueKind;
  start: number;
  end: number;
  original: string;
  suggestions: string[];
  message: string;
  rule: string;
}

/**
 * Preserves capitalization pattern of `original` when applying `replacement`.
 */
export function preserveCase(original: string, replacement: string): string {
  if (!original || !replacement) return replacement;
  const isAllUpper =
    original.length > 1 &&
    original === original.toLocaleUpperCase('ru-RU') &&
    original !== original.toLocaleLowerCase('ru-RU');
  if (isAllUpper) {
    return replacement.toLocaleUpperCase('ru-RU');
  }
  const firstChar = original[0];
  const isTitle =
    firstChar === firstChar.toLocaleUpperCase('ru-RU') &&
    firstChar !== firstChar.toLocaleLowerCase('ru-RU');
  if (isTitle) {
    return replacement[0].toLocaleUpperCase('ru-RU') + replacement.slice(1);
  }
  return replacement;
}

/**
 * High-frequency Russian spelling mistakes where Hunspell ranking alone may miss the obvious fix.
 */
export const COMMON_RU_CORRECTIONS: Record<string, string[]> = {
  превет: ['привет'],
  приветсвую: ['приветствую'],
  здравстуйте: ['здравствуйте'],
  здраствуйте: ['здравствуйте'],
  извените: ['извините'],
  извени: ['извини'],
  пожалуста: ['пожалуйста'],
  пожалуйсто: ['пожалуйста'],
  спасиба: ['спасибо'],
  сдесь: ['здесь'],
  зделал: ['сделал'],
  зделала: ['сделала'],
  зделало: ['сделало'],
  зделали: ['сделали'],
  зделать: ['сделать'],
  зделаю: ['сделаю'],
  зделаем: ['сделаем'],
  зделан: ['сделан'],
  зделано: ['сделано'],
  програма: ['программа'],
  програмы: ['программы'],
  програмист: ['программист'],
  арфография: ['орфография'],
  арфографию: ['орфографию'],
  орфогрофия: ['орфография'],
  пунтукция: ['пунктуация'],
  пунктуция: ['пунктуация'],
  пунктуцию: ['пунктуацию'],
  ошыбка: ['ошибка'],
  ошыбки: ['ошибки'],
  ошыбок: ['ошибок'],
  малако: ['молоко'],
  агенство: ['агентство'],
  агенства: ['агентства'],
  агенстве: ['агентстве'],
  искуство: ['искусство'],
  искуства: ['искусства'],
  искуственный: ['искусственный'],
  инцедент: ['инцидент'],
  прецендент: ['прецедент'],
  будующее: ['будущее'],
  будующий: ['будущий'],
  следущий: ['следующий'],
  следущая: ['следующая'],
  следущее: ['следующее'],
  учавствовать: ['участвовать'],
  учавствую: ['участвую'],
  учавствовал: ['участвовал'],
  чувсвовать: ['чувствовать'],
  чуствовать: ['чувствовать'],
  чуство: ['чувство'],
  пробывать: ['пробовать'],
  попробывать: ['попробовать'],
  симпотичный: ['симпатичный'],
  симпотичная: ['симпатичная'],
  координально: ['кардинально'],
  придти: ['прийти'],
  выйграть: ['выиграть'],
  выйграл: ['выиграл'],
  выйгрыш: ['выигрыш'],
  дешовый: ['дешёвый', 'дешевый'],
  девченка: ['девчонка'],
  цыфра: ['цифра'],
  цыфры: ['цифры'],
  брошура: ['брошюра'],
  парашут: ['парашют'],
  жури: ['жюри'],
  врятли: ['вряд ли'],
  врядли: ['вряд ли'],
  вобщем: ['в общем'],
  вообщем: ['в общем'],
  вобще: ['вообще'],
  щас: ['сейчас'],
  сичас: ['сейчас'],
  севодня: ['сегодня'],
  сегодне: ['сегодня'],
  завтро: ['завтра'],
  вчира: ['вчера'],
  канечно: ['конечно'],
  канэшно: ['конечно'],
  патаму: ['потому'],
  потаму: ['потому'],
  пачему: ['почему'],
  почиму: ['почему'],
  черезчур: ['чересчур'],
  черезвычайно: ['чрезвычайно'],
  рассчет: ['расчёт', 'расчет'],
  расчитать: ['рассчитать'],
  расчитывать: ['рассчитывать'],
  расчитываю: ['рассчитываю'],
  акуратный: ['аккуратный'],
  акуратно: ['аккуратно'],
  територия: ['территория'],
  коректировка: ['корректировка'],
  коректно: ['корректно'],
  колличество: ['количество'],
  качетсво: ['качество'],
  качесво: ['качество'],
  интерфэйс: ['интерфейс'],
  интрфейс: ['интерфейс'],
  преложение: ['предложение', 'приложение'],
  придложение: ['предложение'],
  докуминт: ['документ'],
  дакумент: ['документ'],
  саобщение: ['сообщение'],
  сообшение: ['сообщение'],
  праверка: ['проверка'],
  граматика: ['грамматика'],
  граммотно: ['грамотно'],
  каторый: ['который'],
  каторая: ['которая'],
  каторые: ['которые'],
  именна: ['именно'],
  слишкам: ['слишком'],
  очинь: ['очень'],
  работаит: ['работает'],
  работат: ['работает'],
  получаеться: ['получается'],
  кажеться: ['кажется'],
  являеться: ['является'],
  придёться: ['придётся'],
  придеться: ['придётся'],
  ложить: ['класть'],
  ихний: ['их'],
  егошний: ['его'],
  еёшний: ['её'],
  тута: ['тут'],
  тама: ['там'],
};

const WB_START = '(?<![а-яёА-ЯЁa-zA-Z0-9])';
const WB_END = '(?![а-яёА-ЯЁa-zA-Z0-9])';

const MULTI_WORD_RU_FIXES: Array<{
  pattern: RegExp;
  replacement: string;
  message: string;
}> = [
  {
    pattern: new RegExp(`${WB_START}по\\s+тому\\s+что${WB_END}`, 'gi'),
    replacement: 'потому что',
    message: 'Союз «потому что» пишется слитно в первом слове',
  },
  {
    pattern: new RegExp(`${WB_START}не\\s+смотря\\s+на\\s+то${WB_END}`, 'gi'),
    replacement: 'несмотря на то',
    message: 'Предлог «несмотря на» в уступительном значении пишется слитно',
  },
  {
    pattern: new RegExp(`${WB_START}как-будто${WB_END}`, 'gi'),
    replacement: 'как будто',
    message: 'Союз «как будто» пишется раздельно, без дефиса',
  },
  {
    pattern: new RegExp(`${WB_START}врят\\s+ли${WB_END}`, 'gi'),
    replacement: 'вряд ли',
    message: 'Частица «вряд ли» пишется через «д»',
  },
  {
    pattern: new RegExp(`${WB_START}все\\s+таки${WB_END}`, 'gi'),
    replacement: 'всё-таки',
    message: 'Частица «всё-таки» пишется через дефис',
  },
  {
    pattern: new RegExp(`${WB_START}всё\\s+таки${WB_END}`, 'gi'),
    replacement: 'всё-таки',
    message: 'Частица «всё-таки» пишется через дефис',
  },
  {
    pattern: new RegExp(`${WB_START}по\\s+моему${WB_END}`, 'gi'),
    replacement: 'по-моему',
    message: 'Наречие / вводное слово «по-моему» пишется через дефис',
  },
  {
    pattern: new RegExp(`${WB_START}по\\s+твоему${WB_END}`, 'gi'),
    replacement: 'по-твоему',
    message: 'Слово «по-твоему» пишется через дефис',
  },
  {
    pattern: new RegExp(`${WB_START}во\\s+первых${WB_END}`, 'gi'),
    replacement: 'во-первых',
    message: 'Вводное слово «во-первых» пишется через дефис',
  },
  {
    pattern: new RegExp(`${WB_START}во\\s+вторых${WB_END}`, 'gi'),
    replacement: 'во-вторых',
    message: 'Вводное слово «во-вторых» пишется через дефис',
  },
  {
    pattern: new RegExp(`${WB_START}в\\s+третьих${WB_END}`, 'gi'),
    replacement: 'в-третьих',
    message: 'Вводное слово «в-третьих» пишется через дефис',
  },
  {
    pattern: new RegExp(`${WB_START}из\\s+за${WB_END}`, 'gi'),
    replacement: 'из-за',
    message: 'Сложный предлог «из-за» пишется через дефис',
  },
  {
    pattern: new RegExp(`${WB_START}из\\s+под${WB_END}`, 'gi'),
    replacement: 'из-под',
    message: 'Сложный предлог «из-под» пишется через дефис',
  },
  {
    pattern: new RegExp(
      `${WB_START}в\\s+течении\\s+(дня|недели|месяца|года|часа|минут|времени|суток|всего)${WB_END}`,
      'gi',
    ),
    replacement: 'в течение $1',
    message: 'Производный предлог времени «в течение» оканчивается на «е»',
  },
];

/**
 * Modern Russian words often absent from older Hunspell dictionaries (zero false positives).
 */
export const RU_TECH_WHITELIST: string[] = [
  'браузер', 'браузере', 'браузера', 'браузеру', 'браузером', 'браузеры',
  'онлайн', 'офлайн', 'оффлайн', 'верстак', 'верстака', 'верстаке', 'верстаком',
  'интерфейс', 'интерфейса', 'интерфейсе', 'интерфейсы',
  'скриншот', 'скриншота', 'скриншоты', 'дедлайн', 'дедлайна',
  'контент', 'контента', 'контенте', 'текстовод', 'текстовода', 'текстоводе',
  'валидатор', 'парсер', 'фронтенд', 'бэкенд', 'мессенджер', 'мессенджеров', 'мессенджере',
  'телеграм', 'яндекс', 'гугл', 'ютуб', 'пиксель', 'пикселей', 'пиксели',
  'кэш', 'кеш', 'блогер', 'блогерам', 'блогеров', 'копирайтер', 'копирайтерам', 'копирайтеров',
  'рерайт', 'синонимайзер', 'автокорректор', 'автокоррекция', 'виджет', 'виджеты',
  'скролл', 'зум', 'чекбокс', 'ползунок', 'превью', 'хеш', 'хеши', 'токен', 'токены',
  'конвертер', 'типографика', 'типографику', 'типографики', 'транслит', 'транслитерация',
  'кириллица', 'латиница', 'файл', 'файла', 'файлы', 'файлов', 'файлами',
  'сервер', 'сервера', 'сервере', 'клиент', 'клиента', 'смартфон', 'смартфона', 'смартфоне',
  'нейросеть', 'нейросети', 'нейросетью', 'антиплагиат', 'фотки', 'фоток', 'фотка',
  'пошагово', 'локально', 'мультиязычную', 'мультиязычный', 'энтропия', 'энтропии',
  'шорткат', 'шорткаты', 'шорткатами', 'адаптивность', 'редирект', 'скрипт', 'скрипты',
];

/**
 * Unambiguous Russian words where 'ё' is mandatory (never alters meaning-dependent pairs
 * like все/всё, небо/нёбо, слез/слёз, узнает/узнаёт, передохнем/передохнём).
 */
export const MANDATORY_YO_MAP: Record<string, string> = {
  еще: 'ещё',
  ее: 'её',
  мое: 'моё',
  твое: 'твоё',
  свое: 'своё',
  принес: 'принёс',
  пришел: 'пришёл',
  ушел: 'ушёл',
  нашел: 'нашёл',
  прошел: 'прошёл',
  дошел: 'дошёл',
  подошел: 'подошёл',
  перешел: 'перешёл',
  вышел: 'вышел', // keep untouched
  идет: 'идёт',
  придет: 'придёт',
  уйдет: 'уйдёт',
  найдет: 'найдёт',
  пройдет: 'пройдёт',
  подойдет: 'подойдёт',
  живет: 'живёт',
  дает: 'даёт',
  создает: 'создаёт',
  передает: 'передаёт',
  берет: 'берёт',
  ведет: 'ведёт',
  ждет: 'ждёт',
  зовет: 'зовёт',
  несет: 'несёт',
  поет: 'поёт',
  растет: 'растёт',
  течет: 'течёт',
  печет: 'печёт',
  счет: 'счёт',
  отчет: 'отчёт',
  расчет: 'расчёт',
  учет: 'учёт',
  недочет: 'недочёт',
  недочетов: 'недочётов',
  недочеты: 'недочёты',
  самолет: 'самолёт',
  вертолет: 'вертолёт',
  полет: 'полёт',
  объем: 'объём',
  объема: 'объёма',
  объемы: 'объёмы',
  прием: 'приём',
  подъем: 'подъём',
  разъем: 'разъём',
  серьезный: 'серьёзный',
  серьезная: 'серьёзная',
  серьезное: 'серьёзное',
  серьезные: 'серьёзные',
  серьезно: 'серьёзно',
  надежный: 'надёжный',
  надежная: 'надёжная',
  надежно: 'надёжно',
  зеленый: 'зелёный',
  зеленая: 'зелёная',
  зеленое: 'зелёное',
  желтый: 'жёлтый',
  желтая: 'жёлтая',
  желтое: 'жёлтое',
  черный: 'чёрный',
  черная: 'чёрная',
  черное: 'чёрное',
  теплый: 'тёплый',
  теплая: 'тёплая',
  теплое: 'тёплое',
  темный: 'тёмный',
  темная: 'тёмная',
  темное: 'тёмное',
  четкий: 'чёткий',
  четкая: 'чёткая',
  четкое: 'чёткое',
  четко: 'чётко',
  легкий: 'лёгкий',
  легкая: 'лёгкая',
  легкое: 'лёгкое',
  твердый: 'твёрдый',
  дешевый: 'дешёвый',
  ребенок: 'ребёнок',
  котенок: 'котёнок',
  молодежь: 'молодёжь',
  платеж: 'платёж',
  чертеж: 'чертёж',
  жилье: 'жильё',
  белье: 'бельё',
  сырье: 'сырьё',
  вдвоем: 'вдвоём',
  втроем: 'втроём',
  вперед: 'вперёд',
  причем: 'причём',
  почем: 'почём',
  нипочем: 'нипочём',
  'все-таки': 'всё-таки',
  четырех: 'четырёх',
  трех: 'трёх',
  звезд: 'звёзд',
  тренажеры: 'тренажёры',
  тренажер: 'тренажёр',
  партнер: 'партнёр',
  партнеры: 'партнёры',
  актер: 'актёр',
  режиссер: 'режиссёр',
  шофер: 'шофёр',
  мед: 'мёд',
  лед: 'лёд',
  елка: 'ёлка',
  ежик: 'ёжик',
};

const LATIN_TO_CYRILLIC: Record<string, string> = {
  a: 'а',
  A: 'А',
  c: 'с',
  C: 'С',
  e: 'е',
  E: 'Е',
  o: 'о',
  O: 'О',
  p: 'р',
  P: 'Р',
  x: 'х',
  X: 'Х',
  y: 'у',
  H: 'Н',
  K: 'К',
  M: 'М',
  T: 'Т',
  B: 'В',
};

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: 'a',
  А: 'A',
  с: 'c',
  С: 'C',
  е: 'e',
  Е: 'E',
  о: 'o',
  О: 'O',
  р: 'p',
  Р: 'P',
  х: 'x',
  Х: 'X',
  у: 'y',
  Н: 'H',
  К: 'K',
  М: 'M',
  Т: 'T',
  В: 'B',
};

/**
 * Finds mandatory 'ё' replacements without modifying ambiguous words like все/всё.
 */
export function findMandatoryYoIssues(text: string): TextIssue[] {
  const issues: TextIssue[] = [];
  const wordRe = /[а-яёА-ЯЁ]+(?:-[а-яёА-ЯЁ]+)*/g;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = wordRe.exec(text)) !== null) {
    const word = match[0];
    const lower = word.toLocaleLowerCase('ru-RU');
    const replacement = MANDATORY_YO_MAP[lower];
    if (replacement && replacement !== lower) {
      const cased = preserveCase(word, replacement);
      issues.push({
        id: `yo-${idx++}-${match.index}`,
        kind: 'yo',
        start: match.index,
        end: match.index + word.length,
        original: word,
        suggestions: [cased],
        message: `В слове «${cased}» используется буква «ё»`,
        rule: 'mandatory-yo',
      });
    }
  }
  return issues;
}

/**
 * Fast rule-based spelling checks: mixed Latin/Cyrillic homoglyphs, repeated words,
 * multi-word phrases, and common Russian typos.
 */
export function checkBasicSpellingRules(
  text: string,
  lang: SpellLang,
  customWords: Set<string> = new Set(),
): TextIssue[] {
  const issues: TextIssue[] = [];
  let seq = 0;

  // 1. Repeated adjacent words (e.g. "в в", "и и", "the the")
  const repeatRe = new RegExp(
    `${WB_START}([a-zA-Zа-яёА-ЯЁ]+)[ \\t]+\\1${WB_END}`,
    'gi',
  );
  let m: RegExpExecArray | null;
  while ((m = repeatRe.exec(text)) !== null) {
    issues.push({
      id: `rep-${seq++}-${m.index}`,
      kind: 'spelling',
      start: m.index,
      end: m.index + m[0].length,
      original: m[0],
      suggestions: [m[1]],
      message: `Повтор слова «${m[1]}»`,
      rule: 'repeated-word',
    });
  }

  // 2. Mixed Cyrillic & Latin letters in the same word (homoglyph typos)
  const mixedRe = /[a-zA-Zа-яёА-ЯЁ]+/g;
  while ((m = mixedRe.exec(text)) !== null) {
    const word = m[0];
    const hasCyr = /[а-яёА-ЯЁ]/.test(word);
    const hasLat = /[a-zA-Z]/.test(word);
    if (hasCyr && hasLat) {
      const cyrCount = (word.match(/[а-яёА-ЯЁ]/g) ?? []).length;
      const latCount = (word.match(/[a-zA-Z]/g) ?? []).length;
      const toCyr = cyrCount >= latCount;
      const fixed = word
        .split('')
        .map((ch) => (toCyr ? (LATIN_TO_CYRILLIC[ch] ?? ch) : (CYRILLIC_TO_LATIN[ch] ?? ch)))
        .join('');
      if (fixed !== word) {
        issues.push({
          id: `homoglyph-${seq++}-${m.index}`,
          kind: 'spelling',
          start: m.index,
          end: m.index + word.length,
          original: word,
          suggestions: [fixed],
          message: toCyr
            ? 'В русском слове найдена латинская буква'
            : 'В латинском слове найдена кириллическая буква',
          rule: 'mixed-alphabet',
        });
      }
    }
  }

  if (lang === 'ru') {
    // 3. Multi-word Russian spelling/hyphenation mistakes
    for (const rule of MULTI_WORD_RU_FIXES) {
      rule.pattern.lastIndex = 0;
      while ((m = rule.pattern.exec(text)) !== null) {
        const raw = m[0];
        const replaced = m[0].replace(new RegExp(rule.pattern.source, 'i'), rule.replacement);
        const cased = preserveCase(raw, replaced);
        issues.push({
          id: `multi-${seq++}-${m.index}`,
          kind: 'spelling',
          start: m.index,
          end: m.index + raw.length,
          original: raw,
          suggestions: [cased],
          message: rule.message,
          rule: 'ru-phrase',
        });
      }
    }

    // 4. Common single-word Russian mistakes
    const ruWordRe = /[а-яёА-ЯЁ]+(?:-[а-яёА-ЯЁ]+)*/g;
    while ((m = ruWordRe.exec(text)) !== null) {
      const word = m[0];
      const lower = word.toLocaleLowerCase('ru-RU');
      if (customWords.has(lower)) continue;
      const suggestions = COMMON_RU_CORRECTIONS[lower];
      if (suggestions && suggestions[0] !== lower) {
        issues.push({
          id: `common-${seq++}-${m.index}`,
          kind: 'spelling',
          start: m.index,
          end: m.index + word.length,
          original: word,
          suggestions: suggestions.map((s) => preserveCase(word, s)),
          message: `Вероятная опечатка в слове «${word}»`,
          rule: 'common-ru-typo',
        });
      }
    }
  }

  return mergeNonOverlappingIssues(issues);
}

/**
 * Textovod-style punctuation and capitalization checker.
 * Categories map directly to color highlights:
 * - 'added' (Yellow): missing comma / dash / punctuation
 * - 'error' (Red): extra space before punctuation, missing space after, duplicate punctuation
 * - 'case'  (Orange): missing capital letter at sentence start or accidental double caps
 */
export function checkPunctuationAndCase(text: string, lang: SpellLang = 'ru'): TextIssue[] {
  const issues: TextIssue[] = [];
  let seq = 0;
  let m: RegExpExecArray | null;

  // 1. Space before punctuation (RED - error): "слово ," -> "слово,"
  const spaceBeforeRe = /[ \t]+([,.;:!?])/g;
  while ((m = spaceBeforeRe.exec(text)) !== null) {
    issues.push({
      id: `p-spbefore-${seq++}-${m.index}`,
      kind: 'error',
      start: m.index,
      end: m.index + m[0].length,
      original: m[0],
      suggestions: [m[1]],
      message: `Лишний пробел перед знаком «${m[1]}»`,
      rule: 'space-before-punct',
    });
  }

  // 2. Duplicate punctuation (RED - error): ",," -> ",", ";;" -> ";"
  const dupPunctRe = /([,;:?!])\1+/g;
  while ((m = dupPunctRe.exec(text)) !== null) {
    // Allow expressive '?!' only when mixed; repeated same mark like ',,' or '!!' is flagged
    if (m[0].length >= 2) {
      issues.push({
        id: `p-dup-${seq++}-${m.index}`,
        kind: 'error',
        start: m.index,
        end: m.index + m[0].length,
        original: m[0],
        suggestions: [m[1]],
        message: `Повторяющийся знак препинания «${m[0]}»`,
        rule: 'duplicate-punct',
      });
    }
  }

  // 3. Missing space after comma / semicolon / colon / sentence-ending punct (RED - error)
  // Excludes decimals (3.14), abbreviations (т.д., т.п., e.g.), and URLs (http://, example.com)
  const missingSpaceRe = /([а-яёА-ЯЁa-zA-Z]{2,})([,;:!?])([а-яёА-ЯЁa-zA-Z])/g;
  while ((m = missingSpaceRe.exec(text)) !== null) {
    const start = m.index + m[1].length;
    const orig = m[2] + m[3];
    issues.push({
      id: `p-nospace-${seq++}-${start}`,
      kind: 'error',
      start,
      end: start + orig.length,
      original: orig,
      suggestions: [`${m[2]} ${m[3]}`],
      message: `Пропущен пробел после «${m[2]}»`,
      rule: 'missing-space-after-punct',
    });
  }

  // Missing space after period between Cyrillic words (e.g. "конец.Начало")
  const missingSpaceDotRe = /([а-яёА-ЯЁ]{2,})\.([А-ЯЁа-яё]{2,})/g;
  while ((m = missingSpaceDotRe.exec(text)) !== null) {
    const start = m.index + m[1].length;
    const orig = '.' + m[2];
    issues.push({
      id: `p-dotspace-${seq++}-${start}`,
      kind: 'error',
      start,
      end: start + orig.length,
      original: orig,
      suggestions: [`. ${m[2][0].toLocaleUpperCase('ru-RU')}${m[2].slice(1)}`],
      message: 'Пропущен пробел после точки',
      rule: 'missing-space-after-dot',
    });
  }

  // 4. Hyphen used instead of em-dash (YELLOW - added): " - " -> " — "
  const hyphenDashRe = /(\s)-(\s)/g;
  while ((m = hyphenDashRe.exec(text)) !== null) {
    issues.push({
      id: `p-dash-${seq++}-${m.index}`,
      kind: 'added',
      start: m.index,
      end: m.index + m[0].length,
      original: m[0],
      suggestions: [`${m[1]}—${m[2]}`],
      message: 'Вместо дефиса между словами ставится тире «—»',
      rule: 'em-dash',
    });
  }

  if (lang === 'ru') {
    // 5. Missing comma before Russian subordinating / contrasting conjunctions (YELLOW - added)
    const commaBeforeRe = new RegExp(
      `([а-яёА-ЯЁ0-9»")]+)([ \\t]+)(а|но|однако|зато|чтобы|чтоб|потому что|так как|поскольку|хотя|если|который|которая|которое|которые|которого|которой|которых|которым|которыми|словно|будто|то есть|а именно)${WB_END}`,
      'gi',
    );
    while ((m = commaBeforeRe.exec(text)) !== null) {
      const prevWord = m[1].toLocaleLowerCase('ru-RU');
      const conj = m[3];
      const conjLower = conj.toLocaleLowerCase('ru-RU');

      // Guard against false positives (e.g., prepositions before "который": "в котором", "на который")
      const skipPrepositions = new Set([
        'в', 'во', 'на', 'с', 'со', 'к', 'ко', 'о', 'об', 'по', 'из', 'от', 'до', 'для', 'за', 'при', 'над', 'под', 'про', 'через', 'у', 'не', 'ни', 'и', 'или', 'то', 'что', 'если', 'а', 'но', 'так', 'как', 'даже',
      ]);
      if (skipPrepositions.has(prevWord)) continue;
      if (conjLower === 'если' && (prevWord === 'даже' || prevWord === 'как')) continue;
      if (conjLower === 'а' && prevWord === 'да') continue;

      const start = m.index;
      const end = m.index + m[1].length + m[2].length + conj.length;
      issues.push({
        id: `p-comma-before-${seq++}-${start}`,
        kind: 'added',
        start,
        end,
        original: text.slice(start, end),
        suggestions: [`${m[1]}, ${conj}`],
        message: `Перед «${conjLower}» обычно ставится запятая`,
        rule: 'comma-before-conjunction',
      });
    }

    // 6. Missing comma after introductory words at sentence start (YELLOW - added)
    const introRe =
      /(^|[.!?…][ \t]+|\n[ \t]*)(конечно|например|во-первых|во-вторых|в-третьих|к сожалению|к счастью|кстати|итак|возможно|вероятно|однако|таким образом|следовательно|по-моему|напротив)([ \t]+)([а-яёa-z])/gi;
    while ((m = introRe.exec(text)) !== null) {
      const prefixLen = m[1].length;
      const intro = m[2];
      const start = m.index + prefixLen;
      const end = start + intro.length;
      const fixedIntro = intro[0].toLocaleUpperCase('ru-RU') + intro.slice(1);
      issues.push({
        id: `p-intro-${seq++}-${start}`,
        kind: 'added',
        start,
        end,
        original: intro,
        suggestions: [`${fixedIntro},`],
        message: `Вводное слово «${fixedIntro}» выделяется запятой`,
        rule: 'comma-after-intro',
      });
    }
  }

  // 7. Lowercase letter at start of text or after sentence-ending punctuation (ORANGE - case)
  const sentStartRe = /(^\s*|[.!?…][ \t]+|\n[ \t]*)([а-яёa-z])/g;
  while ((m = sentStartRe.exec(text)) !== null) {
    // Avoid flagging abbreviations like "т. д." or "т. п."
    const before = text.slice(Math.max(0, m.index - 2), m.index + m[1].length);
    if (/(?:^|\s)[тдпге]\.\s*$/i.test(before)) continue;

    const start = m.index + m[1].length;
    const ch = m[2];
    const upper = ch.toLocaleUpperCase('ru-RU');
    if (upper !== ch) {
      issues.push({
        id: `p-case-${seq++}-${start}`,
        kind: 'case',
        start,
        end: start + 1,
        original: ch,
        suggestions: [upper],
        message: 'Предложение начинается с заглавной буквы',
        rule: 'sentence-case',
      });
    }
  }

  // 8. Accidental double capital at start of word (ORANGE - case): "ПРивет" -> "Привет"
  const doubleCapRe = new RegExp(
    `${WB_START}([А-ЯЁA-Z]{2})([а-яёa-z]{2,})${WB_END}`,
    'g',
  );
  while ((m = doubleCapRe.exec(text)) !== null) {
    const word = m[0];
    const fixed = word[0] + word.slice(1).toLocaleLowerCase('ru-RU');
    issues.push({
      id: `p-dblcap-${seq++}-${m.index}`,
      kind: 'case',
      start: m.index,
      end: m.index + word.length,
      original: word,
      suggestions: [fixed],
      message: 'Случайная вторая заглавная буква в начале слова',
      rule: 'double-cap',
    });
  }

  return mergeNonOverlappingIssues(issues);
}

/**
 * Sorts issues by start offset and drops overlapping lower-priority spans so inline
 * rendering and batch replacement are always safe and deterministic.
 */
export function mergeNonOverlappingIssues(issues: TextIssue[]): TextIssue[] {
  const priority: Record<IssueKind, number> = {
    spelling: 4,
    error: 3,
    added: 2,
    case: 1,
    yo: 1,
  };

  const sorted = [...issues].sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    return priority[b.kind] - priority[a.kind];
  });

  const result: TextIssue[] = [];
  let lastEnd = -1;

  for (const item of sorted) {
    if (item.start >= lastEnd && item.end > item.start) {
      result.push(item);
      lastEnd = item.end;
    }
  }
  return result;
}

export function applySingleFix(text: string, issue: TextIssue, replacement: string): string {
  if (issue.start < 0 || issue.end > text.length || issue.start >= issue.end) {
    return text;
  }
  return text.slice(0, issue.start) + replacement + text.slice(issue.end);
}

export function applyAllFixes(text: string, issues: TextIssue[]): string {
  const safe = mergeNonOverlappingIssues(issues);
  let out = text;
  // Apply from end to start so earlier indices remain exact
  for (let i = safe.length - 1; i >= 0; i--) {
    const issue = safe[i];
    const firstSuggestion = issue.suggestions[0];
    if (firstSuggestion !== undefined) {
      out = out.slice(0, issue.start) + firstSuggestion + out.slice(issue.end);
    }
  }
  return out;
}

export function countSentences(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const parts = trimmed
    .split(/[.!?…]+(?:\s+|$)|\n+/)
    .map((s) => s.trim())
    .filter((s) => /[а-яёa-z0-9]/i.test(s));
  return parts.length;
}
