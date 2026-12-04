import {useEffect, useMemo, useState} from 'react';
import {
  ArrowLeftRight,
  Copy,
  Eraser,
  FileInput,
  GitCompare,
  Languages,
  Quote,
  Replace,
  RotateCcw,
  Search,
  SlidersHorizontal,
  SpellCheck,
  Trash2,
} from 'lucide-react';
import {
  applyRussianTypography,
  cleanWhitespace,
  computeLineDiff,
  countMatches,
  getTextStats,
  searchAndReplace,
  transformCase,
  transliterateGost,
  type CaseMode,
} from '../utils/textTools';
import {useCopy} from '../hooks/useCopy';
import {SpellingWorkspace} from './text/SpellingWorkspace';

export type TextSubTab = 'spelling' | 'edit' | 'diff';

interface TextToolProps {
  onNotify: (msg: string) => void;
  initialSubTab?: TextSubTab;
}

const SAMPLE_EDIT_TEXT = `   "Верстак" - это быстрый набор   утилит  прямо в браузере...


Он работает "локально" и не отправляет ваши файлы в сеть.   Проверьте типографику,   удалите лишние пробелы или переведите текст в транслит по ГОСТ!`;

const SAMPLE_DIFF_A = `Конфигурация сборки v1.4
Формат изображений: PNG
Качество сжатия: 90%
Очистка EXIF: отключена
Экспорт: по одному файлу`;

const SAMPLE_DIFF_B = `Конфигурация сборки v1.5
Формат изображений: WebP
Качество сжатия: 80%
Очистка EXIF: включена
Экспорт: архив ZIP`;

export function TextTool({onNotify, initialSubTab = 'spelling'}: TextToolProps) {
  const [subTab, setSubTab] = useState<TextSubTab>(initialSubTab);
  const [text, setText] = useState<string>('');
  const [history, setHistory] = useState<string[]>([]);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // Search & Replace state
  const [findQuery, setFindQuery] = useState('');
  const [replaceValue, setReplaceValue] = useState('');
  const [useRegex, setUseRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);

  // Diff state
  const [textA, setTextA] = useState(SAMPLE_DIFF_A);
  const [textB, setTextB] = useState(SAMPLE_DIFF_B);

  const copy = useCopy(onNotify);

  const stats = useMemo(() => getTextStats(text), [text]);
  const matchInfo = useMemo(
    () => countMatches(text, findQuery, {useRegex, caseSensitive}),
    [text, findQuery, useRegex, caseSensitive],
  );
  const diff = useMemo(() => computeLineDiff(textA, textB), [textA, textB]);

  const handleTextUpdate = (next: string, pushHistory = false) => {
    if (pushHistory && next !== text) {
      setHistory((prev) => [...prev.slice(-19), text]);
    }
    setText(next);
  };

  const applyTransform = (fn: (input: string) => string, label: string) => {
    if (!text) {
      onNotify('Сначала введите или вставьте текст');
      return;
    }
    const next = fn(text);
    if (next === text) {
      onNotify(`${label}: изменений не потребовалось`);
      return;
    }
    setHistory((prev) => [...prev.slice(-19), text]);
    setText(next);
    onNotify(`Готово: ${label}`);
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setText(prev);
    onNotify('Последнее действие отменено');
  };

  const handleReplaceAll = () => {
    if (!findQuery) return;
    const res = searchAndReplace(text, findQuery, replaceValue, {useRegex, caseSensitive});
    if (res.error) {
      onNotify(res.error);
      return;
    }
    if (res.count === 0) {
      onNotify('Совпадений не найдено');
      return;
    }
    setHistory((prev) => [...prev.slice(-19), text]);
    setText(res.result);
    onNotify(`Заменено совпадений: ${res.count}`);
  };

  const caseButtons: Array<{mode: CaseMode; label: string; title: string}> = [
    {mode: 'upper', label: 'АБВ', title: 'Верхний регистр'},
    {mode: 'lower', label: 'абв', title: 'Нижний регистр'},
    {mode: 'sentence', label: 'Как в предложении', title: 'Как в предложении'},
    {mode: 'title', label: 'Каждое Слово', title: 'С заглавной буквы'},
  ];

  return (
    <div className="space-y-4">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Режим работы с текстом"
          className="inline-flex flex-wrap p-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'spelling'}
            onClick={() => setSubTab('spelling')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[4px] transition-colors whitespace-nowrap ${
              subTab === 'spelling'
                ? 'bg-[#EA580C] text-white'
                : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
            }`}
          >
            <SpellCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
            Орфография и пунктуация
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'edit'}
            onClick={() => setSubTab('edit')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[4px] transition-colors whitespace-nowrap ${
              subTab === 'edit'
                ? 'bg-[#EA580C] text-white'
                : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={1.5} />
            Редактура и замена
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'diff'}
            onClick={() => setSubTab('diff')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[4px] transition-colors whitespace-nowrap ${
              subTab === 'diff'
                ? 'bg-[#EA580C] text-white'
                : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" strokeWidth={1.5} />
            Сравнить тексты
          </button>
        </div>

        {subTab === 'edit' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setHistory((prev) => [...prev.slice(-19), text]);
                setText(SAMPLE_EDIT_TEXT);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors"
            >
              <FileInput className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
              Пример текста
            </button>
            <button
              type="button"
              onClick={handleUndo}
              disabled={history.length === 0}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] disabled:opacity-40 active:scale-[0.99] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
              Отменить
            </button>
            <button
              type="button"
              onClick={() => void copy(text)}
              disabled={!text}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs font-medium disabled:opacity-40 active:scale-[0.99] transition-colors"
            >
              <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
              Копировать
            </button>
          </div>
        )}
      </div>

      {subTab === 'spelling' ? (
        <SpellingWorkspace
          text={text}
          onChangeText={handleTextUpdate}
          canUndo={history.length > 0}
          onUndo={handleUndo}
          onNotify={onNotify}
        />
      ) : subTab === 'edit' ? (
        <div className="space-y-3">
          {/* Quick One-Click Actions */}
          <div className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => applyTransform(cleanWhitespace, 'лишние пробелы и пустые строки удалены')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors whitespace-nowrap"
              >
                <Eraser className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
                Убрать лишние пробелы
              </button>
              <button
                type="button"
                onClick={() => applyTransform(applyRussianTypography, 'применена типографика')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors whitespace-nowrap"
              >
                <Quote className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
                Типографика («ёлочки» и —)
              </button>
              <button
                type="button"
                onClick={() => applyTransform(transliterateGost, 'выполнена транслитерация по ГОСТ')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors whitespace-nowrap"
              >
                <Languages className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
                Транслит ГОСТ
              </button>

              <span
                className="hidden sm:inline-block w-[1px] h-5 bg-[#E4E4E7] dark:bg-[#27272A] mx-1"
                aria-hidden="true"
              />

              {caseButtons.map((btn) => (
                <button
                  key={btn.mode}
                  type="button"
                  onClick={() => applyTransform((t) => transformCase(t, btn.mode), btn.title.toLowerCase())}
                  className="px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors whitespace-nowrap"
                >
                  {btn.label}
                </button>
              ))}

              <button
                type="button"
                onClick={() => {
                  if (!text) return;
                  setHistory((prev) => [...prev.slice(-19), text]);
                  setText('');
                }}
                disabled={!text}
                aria-label="Очистить редактор"
                className="ml-auto p-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-[#71717A] hover:text-red-500 disabled:opacity-40 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>

            {/* Search & Replace Strip */}
            <div className="pt-2.5 border-t border-[#E4E4E7] dark:border-[#27272A] grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
              <div className="md:col-span-4 relative">
                <Search
                  className="w-3.5 h-3.5 text-[#71717A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={1.5}
                />
                <input
                  type="text"
                  value={findQuery}
                  onChange={(e) => setFindQuery(e.target.value)}
                  placeholder="Найти…"
                  aria-label="Найти в тексте"
                  className="w-full h-8 pl-8 pr-2.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs font-mono text-[#18181B] dark:text-[#F4F4F5] focus:outline-none focus:border-[#EA580C]"
                />
              </div>
              <div className="md:col-span-4 relative">
                <Replace
                  className="w-3.5 h-3.5 text-[#71717A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={1.5}
                />
                <input
                  type="text"
                  value={replaceValue}
                  onChange={(e) => setReplaceValue(e.target.value)}
                  placeholder="Заменить на…"
                  aria-label="Заменить на"
                  className="w-full h-8 pl-8 pr-2.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs font-mono text-[#18181B] dark:text-[#F4F4F5] focus:outline-none focus:border-[#EA580C]"
                />
              </div>
              <div className="md:col-span-4 flex items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={useRegex}
                  onClick={() => setUseRegex((v) => !v)}
                  className={`h-8 px-2.5 rounded-[6px] font-mono text-xs border transition-colors ${
                    useRegex
                      ? 'border-[#EA580C] bg-[#EA580C] text-white'
                      : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-[#52525B] dark:text-[#A1A1AA]'
                  }`}
                >
                  .*
                </button>
                <button
                  type="button"
                  aria-pressed={caseSensitive}
                  onClick={() => setCaseSensitive((v) => !v)}
                  className={`h-8 px-2.5 rounded-[6px] font-mono text-xs border transition-colors ${
                    caseSensitive
                      ? 'border-[#EA580C] bg-[#EA580C] text-white'
                      : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-[#52525B] dark:text-[#A1A1AA]'
                  }`}
                >
                  Aa
                </button>
                <button
                  type="button"
                  onClick={handleReplaceAll}
                  disabled={!findQuery || Boolean(matchInfo.error)}
                  className="flex-1 h-8 px-3 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] hover:border-[#EA580C] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] disabled:opacity-40 active:scale-[0.99] transition-colors whitespace-nowrap"
                >
                  Заменить все
                  {findQuery && !matchInfo.error ? ` (${matchInfo.count})` : ''}
                </button>
              </div>
            </div>
            {matchInfo.error && (
              <p className="text-xs text-red-500 font-mono">{matchInfo.error}</p>
            )}
          </div>

          {/* Main Editor Panel + Compact Status Bar */}
          <div className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Вставьте или введите текст для обработки…"
              aria-label="Редактор текста"
              rows={13}
              className="w-full p-4 bg-transparent text-sm leading-relaxed text-[#18181B] dark:text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none resize-y min-h-[280px]"
            />

            {/* Technical Status Bar */}
            <div
              data-testid="text-status-bar"
              className="px-4 py-2 border-t border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-[#52525B] dark:text-[#A1A1AA]"
            >
              <span>
                Символы: <strong className="text-[#18181B] dark:text-[#F4F4F5] font-medium">{stats.chars}</strong>
              </span>
              <span>
                Без пробелов:{' '}
                <strong className="text-[#18181B] dark:text-[#F4F4F5] font-medium">{stats.charsNoSpaces}</strong>
              </span>
              <span>
                Слова: <strong className="text-[#18181B] dark:text-[#F4F4F5] font-medium">{stats.words}</strong>
              </span>
              <span>
                Абзацы: <strong className="text-[#18181B] dark:text-[#F4F4F5] font-medium">{stats.paragraphs}</strong>
              </span>
              <span className="sm:ml-auto">
                Время чтения:{' '}
                <strong className="text-[#18181B] dark:text-[#F4F4F5] font-medium">{stats.readingLabel}</strong>
              </span>
            </div>
          </div>
        </div>
      ) : (
        /* Diff Mode */
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden">
              <div className="px-3.5 py-2 border-b border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-between text-xs">
                <label htmlFor="diff-a" className="font-medium text-[#18181B] dark:text-[#F4F4F5]">
                  Текст А (было)
                </label>
                <span className="font-mono text-[#71717A] tabular-nums">
                  {textA ? textA.split('\n').length : 0} стр.
                </span>
              </div>
              <textarea
                id="diff-a"
                value={textA}
                onChange={(e) => setTextA(e.target.value)}
                rows={7}
                className="w-full p-3.5 bg-transparent font-mono text-xs leading-relaxed text-[#18181B] dark:text-[#F4F4F5] focus:outline-none resize-y"
              />
            </div>

            <div className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden">
              <div className="px-3.5 py-2 border-b border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-between text-xs">
                <label htmlFor="diff-b" className="font-medium text-[#18181B] dark:text-[#F4F4F5]">
                  Текст Б (стало)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTextA(textB);
                      setTextB(textA);
                    }}
                    className="inline-flex items-center gap-1 text-[#71717A] hover:text-[#EA580C] transition-colors"
                  >
                    <ArrowLeftRight className="w-3 h-3" strokeWidth={1.5} />
                    Поменять
                  </button>
                  <span className="font-mono text-[#71717A] tabular-nums">
                    {textB ? textB.split('\n').length : 0} стр.
                  </span>
                </div>
              </div>
              <textarea
                id="diff-b"
                value={textB}
                onChange={(e) => setTextB(e.target.value)}
                rows={7}
                className="w-full p-3.5 bg-transparent font-mono text-xs leading-relaxed text-[#18181B] dark:text-[#F4F4F5] focus:outline-none resize-y"
              />
            </div>
          </div>

          {/* Diff Output */}
          <section
            aria-label="Результат сравнения текстов"
            className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[#18181B] dark:text-[#F4F4F5]">
                Отличия по строкам и словам
              </span>
              <div className="flex items-center gap-3 font-mono tabular-nums">
                <span className="text-[#10B981]">+{diff.added} добавлено</span>
                <span className="text-red-500">−{diff.removed} удалено</span>
              </div>
            </div>

            <div className="overflow-x-auto font-mono text-xs leading-6 divide-y divide-[#E4E4E7]/50 dark:divide-[#27272A]/50">
              {diff.lines.map((line, idx) => {
                const rowBg =
                  line.type === 'add'
                    ? 'bg-[#10B981]/12'
                    : line.type === 'remove'
                      ? 'bg-red-500/12'
                      : '';
                const marker = line.type === 'add' ? '+' : line.type === 'remove' ? '−' : ' ';
                const markerColor =
                  line.type === 'add'
                    ? 'text-[#10B981]'
                    : line.type === 'remove'
                      ? 'text-red-500'
                      : 'text-[#71717A]';

                return (
                  <div key={idx} className={`flex items-stretch ${rowBg}`}>
                    <span className="w-10 px-2 text-right select-none text-[#71717A] border-r border-[#E4E4E7] dark:border-[#27272A] tabular-nums shrink-0">
                      {line.lineA ?? ''}
                    </span>
                    <span className="w-10 px-2 text-right select-none text-[#71717A] border-r border-[#E4E4E7] dark:border-[#27272A] tabular-nums shrink-0">
                      {line.lineB ?? ''}
                    </span>
                    <span className={`w-6 text-center select-none font-semibold shrink-0 ${markerColor}`}>
                      {marker}
                    </span>
                    <div className="px-2 py-0.5 whitespace-pre-wrap break-words flex-1 text-[#18181B] dark:text-[#F4F4F5]">
                      {line.inlineParts ? (
                        line.inlineParts.map((part, pIdx) => (
                          <span
                            key={pIdx}
                            className={
                              part.type === 'add'
                                ? 'bg-[#10B981]/30 rounded-[2px] px-0.5'
                                : part.type === 'remove'
                                  ? 'bg-red-500/30 line-through rounded-[2px] px-0.5'
                                  : ''
                            }
                          >
                            {part.value}
                          </span>
                        ))
                      ) : (
                        line.text || '\u00A0'
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
