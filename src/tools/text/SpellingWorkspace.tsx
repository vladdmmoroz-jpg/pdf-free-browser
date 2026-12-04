import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  BookPlus,
  Check,
  CheckCheck,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Download,
  FileInput,
  FolderOpen,
  History,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  SpellCheck,
  Square,
  Trash2,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import {getTextStats} from '../../utils/textTools';
import {
  applyAllFixes,
  applySingleFix,
  checkBasicSpellingRules,
  checkPunctuationAndCase,
  countSentences,
  findMandatoryYoIssues,
  mergeNonOverlappingIssues,
  type IssueKind,
  type SpellLang,
  type TextIssue,
} from '../../utils/spellingRules';
import {useCopy} from '../../hooks/useCopy';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface SpellingWorkspaceProps {
  text: string;
  onChangeText: (next: string, pushHistory?: boolean) => void;
  canUndo: boolean;
  onUndo: () => void;
  onNotify: (msg: string) => void;
}

type CheckMode = 'spelling' | 'punctuation' | 'all';

interface HistoryEntry {
  id: string;
  timestamp: number;
  mode: CheckMode;
  lang: SpellLang;
  issuesCount: number;
  snippet: string;
  fullText: string;
}

interface WorkerResponse {
  id: number;
  type: 'ready' | 'result' | 'error';
  lang: SpellLang;
  issues?: TextIssue[];
  error?: string;
}

const HISTORY_STORAGE_KEY = 'verstak-spell-history';
const DICT_STORAGE_KEY = 'verstak-spell-dict';

const SAMPLE_SPELLING_TEXT = `превет! сдесь можно быстро проверить арфографию , пунктуцию и опечатки.
Конечно это удобный интрфейс - он работает локально в браузере и не отправляет текcт на сервер.
Мы еще не знаем все детали но когда пришел новый отчет стало понятно по тому что агенство зделало акуратный разбор ошибок.
Нажмите «Орфография», «Пунктуация» или «Исправить все ошибки» чтобы увидеть результат!`;

function loadStorageArray<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function saveStorageArray<T>(key: string, items: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore quota or storage restriction
  }
}

function getAppBaseUrl(): string {
  try {
    return new URL('./', window.location.href).href;
  } catch {
    return '/';
  }
}

function getIssueMeta(kind: IssueKind): {
  label: string;
  markClass: string;
  activeMarkClass: string;
  badgeClass: string;
} {
  switch (kind) {
    case 'spelling':
      return {
        label: 'Орфография',
        markClass:
          'bg-red-500/15 text-red-700 dark:text-red-300 underline decoration-wavy decoration-red-500 underline-offset-4',
        activeMarkClass: 'bg-red-500/30 ring-1 ring-red-500',
        badgeClass: 'text-red-600 dark:text-red-400 border-red-500/40 bg-red-500/10',
      };
    case 'added':
      return {
        label: 'Знак добавлен',
        markClass:
          'bg-amber-500/20 text-amber-800 dark:text-amber-200 border-b-2 border-amber-500',
        activeMarkClass: 'bg-amber-500/35 ring-1 ring-amber-500',
        badgeClass: 'text-amber-700 dark:text-amber-300 border-amber-500/40 bg-amber-500/10',
      };
    case 'error':
      return {
        label: 'Вероятно ошибка',
        markClass:
          'bg-red-500/15 text-red-700 dark:text-red-300 border-b-2 border-red-500',
        activeMarkClass: 'bg-red-500/30 ring-1 ring-red-500',
        badgeClass: 'text-red-600 dark:text-red-400 border-red-500/40 bg-red-500/10',
      };
    case 'case':
      return {
        label: 'Регистр буквы',
        markClass:
          'bg-[#EA580C]/20 text-[#9A3412] dark:text-[#FDBA74] border-b-2 border-[#EA580C]',
        activeMarkClass: 'bg-[#EA580C]/35 ring-1 ring-[#EA580C]',
        badgeClass: 'text-[#EA580C] border-[#EA580C]/40 bg-[#EA580C]/10',
      };
    case 'yo':
      return {
        label: 'Буква «ё»',
        markClass:
          'bg-[#10B981]/18 text-[#047857] dark:text-[#6EE7B7] border-b-2 border-[#10B981]',
        activeMarkClass: 'bg-[#10B981]/30 ring-1 ring-[#10B981]',
        badgeClass: 'text-[#10B981] border-[#10B981]/40 bg-[#10B981]/10',
      };
  }
}

export function SpellingWorkspace({
  text,
  onChangeText,
  canUndo,
  onUndo,
  onNotify,
}: SpellingWorkspaceProps) {
  const [lang, setLang] = useState<SpellLang>('ru');
  const [enableYo, setEnableYo] = useState<boolean>(true);
  const [isChecking, setIsChecking] = useState<boolean>(false);
  const [activeMode, setActiveMode] = useState<CheckMode | null>(null);
  const [issues, setIssues] = useState<TextIssue[]>([]);
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [lastAllFixCount, setLastAllFixCount] = useState<number | null>(null);
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [isListening, setIsListening] = useState<boolean>(false);
  const [showHistory, setShowHistory] = useState<boolean>(false);

  const [historyItems, setHistoryItems] = useState<HistoryEntry[]>(() =>
    loadStorageArray<HistoryEntry>(HISTORY_STORAGE_KEY),
  );
  const [customDict, setCustomDict] = useState<string[]>(() =>
    loadStorageArray<string>(DICT_STORAGE_KEY),
  );

  const copy = useCopy(onNotify);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const reqIdRef = useRef<number>(0);
  const pendingRef = useRef<
    Map<number, {resolve: (issues: TextIssue[]) => void; reject: (err: Error) => void}>
  >(new Map());
  const recognitionRef = useRef<{stop: () => void} | null>(null);
  const textRef = useRef(text);
  textRef.current = text;

  const speechRecognitionAvailable = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as Record<string, unknown>;
    return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
  }, []);

  const speechSynthesisAvailable = useMemo(() => {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }, []);

  // Initialize background Hunspell Web Worker and warm up selected language dictionary
  useEffect(() => {
    const worker = new Worker(new URL('../../workers/spellWorker.ts', import.meta.url), {
      type: 'module',
    });
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      const pending = pendingRef.current.get(msg.id);
      if (!pending) return;
      pendingRef.current.delete(msg.id);
      if (msg.type === 'error') {
        pending.reject(new Error(msg.error || 'Ошибка словаря'));
      } else {
        pending.resolve(msg.issues ?? []);
      }
    };

    worker.onerror = () => {
      pendingRef.current.forEach((p) => p.reject(new Error('Сбой фоновой проверки')));
      pendingRef.current.clear();
    };

    // Silent warmup of Russian dictionary on mount
    const warmId = ++reqIdRef.current;
    worker.postMessage({
      id: warmId,
      type: 'warmup',
      lang: 'ru',
      baseUrl: getAppBaseUrl(),
    });

    return () => {
      worker.terminate();
      workerRef.current = null;
      pendingRef.current.clear();
      recognitionRef.current?.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Pre-warm language dictionary when language switches
  useEffect(() => {
    if (!workerRef.current) return;
    const warmId = ++reqIdRef.current;
    workerRef.current.postMessage({
      id: warmId,
      type: 'warmup',
      lang,
      baseUrl: getAppBaseUrl(),
    });
  }, [lang]);

  const runWorkerSpellCheck = useCallback(
    (sourceText: string, language: SpellLang, dictWords: string[]): Promise<TextIssue[]> => {
      const worker = workerRef.current;
      if (!worker) {
        return Promise.resolve(
          checkBasicSpellingRules(
            sourceText,
            language,
            new Set(dictWords.map((w) => w.toLocaleLowerCase('ru-RU'))),
          ),
        );
      }

      return new Promise<TextIssue[]>((resolve) => {
        const id = ++reqIdRef.current;
        const timeout = window.setTimeout(() => {
          if (pendingRef.current.has(id)) {
            pendingRef.current.delete(id);
            resolve(
              checkBasicSpellingRules(
                sourceText,
                language,
                new Set(dictWords.map((w) => w.toLocaleLowerCase('ru-RU'))),
              ),
            );
          }
        }, 12000);

        pendingRef.current.set(id, {
          resolve: (found) => {
            window.clearTimeout(timeout);
            resolve(found);
          },
          reject: () => {
            window.clearTimeout(timeout);
            resolve(
              checkBasicSpellingRules(
                sourceText,
                language,
                new Set(dictWords.map((w) => w.toLocaleLowerCase('ru-RU'))),
              ),
            );
          },
        });

        worker.postMessage({
          id,
          type: 'check',
          lang: language,
          baseUrl: getAppBaseUrl(),
          text: sourceText,
          customWords: dictWords,
        });
      });
    },
    [],
  );

  const pushHistoryEntry = useCallback(
    (mode: CheckMode, fullText: string, issuesCount: number) => {
      const trimmed = fullText.trim();
      if (!trimmed) return;
      const entry: HistoryEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        mode,
        lang,
        issuesCount,
        snippet: trimmed.replace(/\s+/g, ' ').slice(0, 96),
        fullText,
      };
      setHistoryItems((prev) => {
        const next = [entry, ...prev.filter((h) => h.fullText !== fullText)].slice(0, 12);
        saveStorageArray(HISTORY_STORAGE_KEY, next);
        return next;
      });
    },
    [lang],
  );

  const handleCheckSpelling = async () => {
    if (!text.trim()) {
      onNotify('Сначала введите или вставьте текст');
      return;
    }
    setIsChecking(true);
    setLastAllFixCount(null);
    try {
      const found = await runWorkerSpellCheck(text, lang, customDict);
      setActiveMode('spelling');
      setIssues(found);
      setSelectedIssueId(found[0]?.id ?? null);
      pushHistoryEntry('spelling', text, found.length);
      onNotify(
        found.length === 0
          ? 'Орфография: ошибок не найдено'
          : `Орфография: найдено замечаний — ${found.length}`,
      );
    } finally {
      setIsChecking(false);
    }
  };

  const handleCheckPunctuation = () => {
    if (!text.trim()) {
      onNotify('Сначала введите или вставьте текст');
      return;
    }
    setLastAllFixCount(null);
    const found = checkPunctuationAndCase(text, lang);
    setActiveMode('punctuation');
    setIssues(found);
    setSelectedIssueId(found[0]?.id ?? null);
    pushHistoryEntry('punctuation', text, found.length);
    onNotify(
      found.length === 0
        ? 'Пунктуация: замечаний не найдено'
        : `Пунктуация: найдено замечаний — ${found.length}`,
    );
  };

  const handleFixAll = async () => {
    if (!text.trim()) {
      onNotify('Сначала введите или вставьте текст');
      return;
    }
    setIsChecking(true);
    try {
      // Pass 1: Spelling + optional mandatory 'ё'
      const spellIssues = await runWorkerSpellCheck(text, lang, customDict);
      const yoIssues = lang === 'ru' && enableYo ? findMandatoryYoIssues(text) : [];
      const pass1Issues = mergeNonOverlappingIssues([...spellIssues, ...yoIssues]).filter(
        (i) => i.suggestions.length > 0,
      );
      const afterSpell = applyAllFixes(text, pass1Issues);

      // Pass 2: Punctuation & sentence capitalization on the spell-corrected text
      const punctIssues = checkPunctuationAndCase(afterSpell, lang).filter(
        (i) => i.suggestions.length > 0,
      );
      const afterPunct = applyAllFixes(afterSpell, punctIssues);

      // Normalize stray double spaces inside lines without destroying paragraph breaks
      const cleaned = afterPunct.replace(/[ \t]{2,}/g, ' ');
      const totalFixes = pass1Issues.length + punctIssues.length;

      if (cleaned !== text) {
        onChangeText(cleaned, true);
      }

      setActiveMode('all');
      setIssues([]);
      setSelectedIssueId(null);
      setLastAllFixCount(totalFixes);
      pushHistoryEntry('all', cleaned, totalFixes);

      onNotify(
        totalFixes > 0
          ? `Исправлено замечаний: ${totalFixes}`
          : 'Ошибок не найдено — текст уже в порядке',
      );
    } finally {
      setIsChecking(false);
    }
  };

  const applyIssueReplacement = (issue: TextIssue, replacement: string) => {
    const nextText = applySingleFix(text, issue, replacement);
    const delta = replacement.length - (issue.end - issue.start);
    onChangeText(nextText, true);

    setIssues((prev) => {
      const updated = prev
        .filter((item) => item.id !== issue.id)
        .map((item) =>
          item.start >= issue.end
            ? {...item, start: item.start + delta, end: item.end + delta}
            : item,
        );
      setSelectedIssueId(updated[0]?.id ?? null);
      return updated;
    });
    onNotify(`Заменено: «${issue.original}» → «${replacement}»`);
  };

  const dismissIssue = (issueId: string) => {
    setIssues((prev) => {
      const next = prev.filter((i) => i.id !== issueId);
      setSelectedIssueId(next[0]?.id ?? null);
      return next;
    });
  };

  const addWordToDictionary = (word: string) => {
    const normalized = word.trim().toLocaleLowerCase('ru-RU');
    if (!normalized) return;
    setCustomDict((prev) => {
      if (prev.includes(normalized)) return prev;
      const next = [...prev, normalized];
      saveStorageArray(DICT_STORAGE_KEY, next);
      return next;
    });
    setIssues((prev) => {
      const next = prev.filter((i) => i.original.toLocaleLowerCase('ru-RU') !== normalized);
      setSelectedIssueId(next[0]?.id ?? null);
      return next;
    });
    onNotify(`Слово «${word}» добавлено в личный словарь`);
  };

  const handleApplyRemainingIssues = () => {
    const fixable = issues.filter((i) => i.suggestions.length > 0);
    if (fixable.length === 0) return;
    const nextText = applyAllFixes(text, fixable);
    onChangeText(nextText, true);
    setIssues([]);
    setSelectedIssueId(null);
    setLastAllFixCount(fixable.length);
    onNotify(`Применено правок: ${fixable.length}`);
  };

  const handlePasteClipboard = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip) {
        onNotify('В буфере обмена нет текста');
        return;
      }
      onChangeText(clip, true);
      setActiveMode(null);
      setIssues([]);
      onNotify('Текст вставлен из буфера');
    } catch {
      onNotify('Нажмите Ctrl+V в поле редактора для вставки');
    }
  };

  const handleLoadFile = async (file: File) => {
    try {
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const loadingTask = pdfjsLib.getDocument({data: bytes});
        try {
          const pdf = await loadingTask.promise;
          const chunks: string[] = [];
          for (let p = 1; p <= pdf.numPages; p++) {
            const page = await pdf.getPage(p);
            const content = await page.getTextContent();
            const pageStr = content.items
              .map((it) => ('str' in it ? it.str : ''))
              .join(' ')
              .replace(/[ \t]+/g, ' ')
              .trim();
            if (pageStr) chunks.push(pageStr);
            page.cleanup();
          }
          const extracted = chunks.join('\n\n');
          if (!extracted) {
            onNotify('В этом PDF нет текстового слоя (возможно, это скан)');
            return;
          }
          onChangeText(extracted, true);
          setActiveMode(null);
          setIssues([]);
          onNotify(`Извлечён текст из ${file.name} (${pdf.numPages} стр.)`);
        } finally {
          await loadingTask.destroy().catch(() => {});
        }
      } else {
        const content = await file.text();
        onChangeText(content, true);
        setActiveMode(null);
        setIssues([]);
        onNotify(`Загружен файл ${file.name}`);
      }
    } catch {
      onNotify('Не удалось прочитать файл');
    }
  };

  const handleDownloadTxt = () => {
    if (!text) return;
    const blob = new Blob([text], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'verstak-text.txt';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify('Текст сохранён в verstak-text.txt');
  };

  const toggleSpeak = () => {
    if (!speechSynthesisAvailable) return;
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    if (!text.trim()) {
      onNotify('Нечего озвучивать — введите текст');
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang === 'ru' ? 'ru-RU' : 'en-US';
    utter.onend = () => setIsSpeaking(false);
    utter.onerror = () => setIsSpeaking(false);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  const toggleVoiceInput = () => {
    if (!speechRecognitionAvailable) {
      onNotify('Голосовой ввод не поддерживается в этом браузере');
      return;
    }
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const w = window as unknown as Record<
      string,
      new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: (ev: {results: ArrayLike<ArrayLike<{transcript: string}>>}) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      }
    >;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;

    const rec = new Ctor();
    rec.lang = lang === 'ru' ? 'ru-RU' : 'en-US';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const parts: string[] = [];
      for (let i = 0; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (res?.[0]?.transcript) parts.push(res[0].transcript.trim());
      }
      const dictated = parts.join(' ').trim();
      if (dictated) {
        const current = textRef.current;
        const sep = current && !/\s$/.test(current) ? ' ' : '';
        onChangeText(`${current}${sep}${dictated}`, true);
      }
    };
    rec.onerror = () => {
      setIsListening(false);
      onNotify('Не удалось получить доступ к микрофону');
    };
    rec.onend = () => setIsListening(false);

    recognitionRef.current = rec;
    setIsListening(true);
    rec.start();
    onNotify('Голосовой ввод включён — диктуйте текст');
  };

  const stats = useMemo(() => getTextStats(text), [text]);
  const sentences = useMemo(() => countSentences(text), [text]);

  const selectedIssue = useMemo(
    () => issues.find((i) => i.id === selectedIssueId) ?? issues[0] ?? null,
    [issues, selectedIssueId],
  );

  // Build inline highlighted segments for the interactive inspection card
  const segments = useMemo(() => {
    if (!activeMode || issues.length === 0) return [];
    const safe = mergeNonOverlappingIssues(issues);
    const out: Array<{type: 'text'; value: string} | {type: 'issue'; issue: TextIssue}> = [];
    let cursor = 0;

    for (const issue of safe) {
      if (issue.start > cursor) {
        out.push({type: 'text', value: text.slice(cursor, issue.start)});
      }
      out.push({type: 'issue', issue});
      cursor = issue.end;
    }
    if (cursor < text.length) {
      out.push({type: 'text', value: text.slice(cursor)});
    }
    return out;
  }, [activeMode, issues, text]);

  return (
    <div className="space-y-4">
      {/* Main Textovod-style Editor Card */}
      <section
        aria-label="Проверка орфографии и пунктуации"
        className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden"
      >
        {/* Top Compact Icon Toolbar (Textovod-inspired) */}
        <div className="px-3 py-2 border-b border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] flex flex-wrap items-center gap-1">
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.md,text/plain,application/pdf,.pdf"
            aria-label="Загрузить текст из файла TXT, MD или PDF"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleLoadFile(f);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={() => void handlePasteClipboard()}
            title="Вставить из буфера"
            aria-label="Вставить из буфера"
            className="p-2 rounded-[6px] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#E4E4E7]/60 dark:hover:bg-[#27272A] active:scale-[0.98] transition-colors"
          >
            <ClipboardPaste className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <button
            type="button"
            onClick={() => void copy(text)}
            disabled={!text}
            title="Копировать текст"
            aria-label="Копировать текст"
            className="p-2 rounded-[6px] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#E4E4E7]/60 dark:hover:bg-[#27272A] disabled:opacity-35 active:scale-[0.98] transition-colors"
          >
            <Copy className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <button
            type="button"
            onClick={() => {
              if (!text) return;
              onChangeText('', true);
              setActiveMode(null);
              setIssues([]);
              setLastAllFixCount(null);
            }}
            disabled={!text}
            title="Очистить поле"
            aria-label="Очистить поле"
            className="p-2 rounded-[6px] text-[#52525B] dark:text-[#A1A1AA] hover:text-red-500 hover:bg-[#E4E4E7]/60 dark:hover:bg-[#27272A] disabled:opacity-35 active:scale-[0.98] transition-colors"
          >
            <Trash2 className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <span className="w-[1px] h-4 bg-[#E4E4E7] dark:bg-[#27272A] mx-1" aria-hidden="true" />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Загрузить текст из файла: TXT, MD, PDF"
            aria-label="Загрузить текст из файла"
            className="p-2 rounded-[6px] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#E4E4E7]/60 dark:hover:bg-[#27272A] active:scale-[0.98] transition-colors"
          >
            <FolderOpen className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <button
            type="button"
            onClick={handleDownloadTxt}
            disabled={!text}
            title="Скачать текст (.txt)"
            aria-label="Скачать текст в файл"
            className="p-2 rounded-[6px] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#E4E4E7]/60 dark:hover:bg-[#27272A] disabled:opacity-35 active:scale-[0.98] transition-colors"
          >
            <Download className="w-4 h-4" strokeWidth={1.5} />
          </button>

          {speechRecognitionAvailable && (
            <button
              type="button"
              onClick={toggleVoiceInput}
              title={isListening ? 'Остановить голосовой ввод' : 'Голосовой ввод'}
              aria-label={isListening ? 'Остановить голосовой ввод' : 'Голосовой ввод'}
              className={`p-2 rounded-[6px] active:scale-[0.98] transition-colors ${
                isListening
                  ? 'bg-[#EA580C] text-white'
                  : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#E4E4E7]/60 dark:hover:bg-[#27272A]'
              }`}
            >
              {isListening ? (
                <MicOff className="w-4 h-4" strokeWidth={1.5} />
              ) : (
                <Mic className="w-4 h-4" strokeWidth={1.5} />
              )}
            </button>
          )}

          {speechSynthesisAvailable && (
            <button
              type="button"
              onClick={toggleSpeak}
              disabled={!text && !isSpeaking}
              title={isSpeaking ? 'Остановить озвучку' : 'Озвучить текст'}
              aria-label={isSpeaking ? 'Остановить озвучку' : 'Озвучить текст'}
              className={`p-2 rounded-[6px] disabled:opacity-35 active:scale-[0.98] transition-colors ${
                isSpeaking
                  ? 'bg-[#EA580C] text-white'
                  : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#E4E4E7]/60 dark:hover:bg-[#27272A]'
              }`}
            >
              {isSpeaking ? (
                <Square className="w-4 h-4" strokeWidth={1.5} />
              ) : (
                <Volume2 className="w-4 h-4" strokeWidth={1.5} />
              )}
            </button>
          )}

          <span className="w-[1px] h-4 bg-[#E4E4E7] dark:bg-[#27272A] mx-1" aria-hidden="true" />

          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Отменить последнее изменение"
            aria-label="Отменить последнее изменение"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] text-xs text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#E4E4E7]/60 dark:hover:bg-[#27272A] disabled:opacity-35 active:scale-[0.98] transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span className="hidden sm:inline">Отменить</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onChangeText(SAMPLE_SPELLING_TEXT, Boolean(text));
              setActiveMode(null);
              setIssues([]);
              setLastAllFixCount(null);
            }}
            className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors whitespace-nowrap"
          >
            <FileInput className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
            Пример с ошибками
          </button>
        </div>

        {/* Main Editable Textarea */}
        <textarea
          value={text}
          onChange={(e) => {
            onChangeText(e.target.value, false);
            if (activeMode) {
              setActiveMode(null);
              setIssues([]);
              setLastAllFixCount(null);
            }
          }}
          spellCheck={false}
          placeholder="Введите или вставьте текст для проверки орфографии и пунктуации…"
          aria-label="Поле для проверки орфографии и пунктуации"
          rows={11}
          className="w-full p-4 bg-transparent text-[15px] leading-relaxed text-[#18181B] dark:text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none resize-y min-h-[240px]"
        />

        {/* Bottom Stats & Language Strip (matches Textovod layout) */}
        <div
          data-testid="spelling-status-bar"
          className="px-4 py-2.5 border-t border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
            <span>
              Символов всего:{' '}
              <strong className="px-1.5 py-0.5 rounded-[4px] bg-[#E4E4E7] dark:bg-[#27272A] text-[#18181B] dark:text-[#F4F4F5] font-semibold">
                {stats.chars}
              </strong>
            </span>
            <span>
              Без пробелов:{' '}
              <strong className="text-[#18181B] dark:text-[#F4F4F5] font-medium">
                {stats.charsNoSpaces}
              </strong>
            </span>
            <span>
              Слов:{' '}
              <strong className="text-[#18181B] dark:text-[#F4F4F5] font-medium">
                {stats.words}
              </strong>
            </span>
            <span>
              Предложений:{' '}
              <strong className="text-[#18181B] dark:text-[#F4F4F5] font-medium">
                {sentences}
              </strong>
            </span>
            <span className="hidden md:inline">
              Чтение:{' '}
              <strong className="text-[#18181B] dark:text-[#F4F4F5] font-medium">
                {stats.readingLabel}
              </strong>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="spell-lang-select"
              className="text-xs text-[#52525B] dark:text-[#A1A1AA]"
            >
              Язык:
            </label>
            <select
              id="spell-lang-select"
              value={lang}
              onChange={(e) => {
                setLang(e.target.value as SpellLang);
                setActiveMode(null);
                setIssues([]);
              }}
              className="h-7 px-2 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] focus:outline-none focus:border-[#EA580C]"
            >
              <option value="ru">Русский</option>
              <option value="en">Английский</option>
            </select>
          </div>
        </div>
      </section>

      {/* Textovod Signature 3 Action Buttons + «ё» Checkbox */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          disabled={isChecking || !text.trim()}
          onClick={() => void handleFixAll()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[6px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs font-semibold tracking-tight disabled:opacity-40 active:scale-[0.99] transition-colors whitespace-nowrap"
        >
          {isChecking ? (
            <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.75} />
          ) : (
            <Wand2 className="w-4 h-4" strokeWidth={1.75} />
          )}
          Исправить все ошибки
        </button>

        <button
          type="button"
          disabled={isChecking || !text.trim()}
          onClick={() => void handleCheckSpelling()}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-[6px] border text-xs font-semibold tracking-tight disabled:opacity-40 active:scale-[0.99] transition-colors whitespace-nowrap ${
            activeMode === 'spelling'
              ? 'border-[#EA580C] bg-[#EA580C]/10 text-[#EA580C]'
              : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C]'
          }`}
        >
          <SpellCheck className="w-4 h-4 text-[#EA580C]" strokeWidth={1.75} />
          Орфография
        </button>

        <button
          type="button"
          disabled={isChecking || !text.trim()}
          onClick={handleCheckPunctuation}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-[6px] border text-xs font-semibold tracking-tight disabled:opacity-40 active:scale-[0.99] transition-colors whitespace-nowrap ${
            activeMode === 'punctuation'
              ? 'border-[#EA580C] bg-[#EA580C]/10 text-[#EA580C]'
              : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C]'
          }`}
        >
          <CheckCheck className="w-4 h-4 text-[#EA580C]" strokeWidth={1.75} />
          Пунктуация
        </button>

        {lang === 'ru' && (
          <label
            title="Кнопка «Исправить все ошибки» поставит «ё» в словах, где она обязательна: ещё, её, принёс. В словах вроде «все» и «всё» буква не меняется — их различает только смысл."
            className="inline-flex items-center gap-2 text-xs text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] cursor-pointer select-none ml-1"
          >
            <input
              type="checkbox"
              checked={enableYo}
              onChange={(e) => setEnableYo(e.target.checked)}
              className="w-4 h-4 rounded-[4px] accent-[#EA580C]"
            />
            <span>«ё» при исправлении всех ошибок</span>
          </label>
        )}

        <button
          type="button"
          onClick={() => setShowHistory((v) => !v)}
          className={`ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-[6px] border text-xs font-medium transition-colors whitespace-nowrap ${
            showHistory
              ? 'border-[#EA580C] text-[#EA580C] bg-[#EA580C]/10'
              : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
          }`}
        >
          <History className="w-3.5 h-3.5" strokeWidth={1.5} />
          История ({historyItems.length})
        </button>
      </div>

      {/* Interactive Check Results & Inline Highlights Panel */}
      {activeMode && (
        <section
          aria-label="Результат проверки текста"
          data-testid="spell-results-panel"
          className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden"
        >
          {/* Result Header */}
          <div className="px-4 py-2.5 border-b border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              {issues.length === 0 ? (
                <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" strokeWidth={1.75} />
              ) : (
                <SpellCheck className="w-4 h-4 text-[#EA580C] shrink-0" strokeWidth={1.75} />
              )}
              <span className="font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                {activeMode === 'spelling' &&
                  (issues.length > 0
                    ? `Орфография: найдено замечаний — ${issues.length}`
                    : 'Орфография: ошибок не найдено')}
                {activeMode === 'punctuation' &&
                  (issues.length > 0
                    ? `Пунктуация: найдено замечаний — ${issues.length}`
                    : 'Пунктуация: замечаний не найдено')}
                {activeMode === 'all' &&
                  (lastAllFixCount && lastAllFixCount > 0
                    ? `Готово: автоматически исправлено замечаний — ${lastAllFixCount}`
                    : 'Ошибок не найдено — текст выглядит аккуратно')}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {issues.some((i) => i.suggestions.length > 0) && (
                <button
                  type="button"
                  onClick={handleApplyRemainingIssues}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[6px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs font-medium active:scale-[0.99] transition-colors"
                >
                  <Check className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Применить все ({issues.filter((i) => i.suggestions.length > 0).length})
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setActiveMode(null);
                  setIssues([]);
                }}
                aria-label="Закрыть панель результатов"
                className="p-1 rounded-[4px] text-[#71717A] hover:text-[#18181B] dark:hover:text-[#F4F4F5]"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
          </div>

          {/* Textovod Color Legend for Punctuation Mode */}
          {activeMode === 'punctuation' && (
            <div className="px-4 py-2 border-b border-[#E4E4E7] dark:border-[#27272A] flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#10B981]" />
                Зелёный — всё хорошо
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-amber-500" />
                Жёлтый — знак добавлен
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-red-500" />
                Красный — вероятно ошибка
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#EA580C]" />
                Оранжевый — регистр первой буквы
              </span>
            </div>
          )}

          {/* Inline Clickable Highlighted Text */}
          {issues.length > 0 ? (
            <>
              <div className="p-4 text-[15px] leading-relaxed whitespace-pre-wrap break-words text-[#18181B] dark:text-[#F4F4F5]">
                {segments.map((seg, idx) => {
                  if (seg.type === 'text') {
                    return <span key={idx}>{seg.value}</span>;
                  }
                  const meta = getIssueMeta(seg.issue.kind);
                  const isSelected = selectedIssue?.id === seg.issue.id;
                  return (
                    <button
                      key={seg.issue.id}
                      type="button"
                      onClick={() => setSelectedIssueId(seg.issue.id)}
                      className={`inline px-0.5 rounded-[3px] cursor-pointer transition-colors ${meta.markClass} ${
                        isSelected ? meta.activeMarkClass : ''
                      }`}
                    >
                      {seg.issue.original}
                    </button>
                  );
                })}
              </div>

              {/* Selected Issue Fix Card */}
              {selectedIssue && (
                <div
                  data-testid="selected-issue-card"
                  className="px-4 py-3 border-t border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-[4px] border text-[11px] font-medium ${getIssueMeta(selectedIssue.kind).badgeClass}`}
                      >
                        {getIssueMeta(selectedIssue.kind).label}
                      </span>
                      <span className="font-mono text-xs text-[#71717A] line-through">
                        {selectedIssue.original}
                      </span>
                      <span className="text-xs text-[#18181B] dark:text-[#F4F4F5]">
                        {selectedIssue.message}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {selectedIssue.suggestions.length > 0 ? (
                        selectedIssue.suggestions.map((sug) => (
                          <button
                            key={sug}
                            type="button"
                            onClick={() => applyIssueReplacement(selectedIssue, sug)}
                            className="px-2.5 py-1 rounded-[6px] bg-[#10B981] hover:bg-[#059669] text-white text-xs font-medium active:scale-[0.99] transition-colors"
                          >
                            {sug}
                          </button>
                        ))
                      ) : (
                        <span className="text-xs text-[#71717A]">
                          Точных вариантов замены не найдено
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {selectedIssue.kind === 'spelling' && !selectedIssue.original.includes(' ') && (
                      <button
                        type="button"
                        onClick={() => addWordToDictionary(selectedIssue.original)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-xs text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] transition-colors"
                      >
                        <BookPlus className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
                        В словарь
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => dismissIssue(selectedIssue.id)}
                      className="px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-xs text-[#71717A] hover:text-[#18181B] dark:hover:text-[#F4F4F5] transition-colors"
                    >
                      Пропустить
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="px-4 py-3 text-xs text-[#10B981] flex items-center justify-between gap-2">
              <span>
                {activeMode === 'all' && lastAllFixCount
                  ? 'Исправленный текст уже находится в поле редактора — его можно скопировать или скачать.'
                  : 'Все проверенные фрагменты соответствуют правилам выбранного режима.'}
              </span>
              {activeMode === 'all' && canUndo && (
                <button
                  type="button"
                  onClick={onUndo}
                  className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#EA580C] underline underline-offset-2 whitespace-nowrap"
                >
                  Вернуть исходный
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {/* Local Check History & Personal Dictionary Drawer */}
      {showHistory && (
        <section
          aria-label="История проверок и личный словарь"
          className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden"
        >
          <div className="px-4 py-2.5 border-b border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#18181B] dark:text-[#F4F4F5]">
              Локальная история проверок
            </span>
            {historyItems.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setHistoryItems([]);
                  saveStorageArray(HISTORY_STORAGE_KEY, []);
                }}
                className="text-xs text-[#71717A] hover:text-red-500 transition-colors"
              >
                Очистить историю
              </button>
            )}
          </div>

          {historyItems.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-[#71717A]">
              История пуста — здесь сохраняются ваши последние проверки локально в браузере
            </div>
          ) : (
            <ul className="divide-y divide-[#E4E4E7] dark:divide-[#27272A] max-h-56 overflow-y-auto">
              {historyItems.map((item) => (
                <li
                  key={item.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[#F5F4F0]/60 dark:hover:bg-[#111113]/60"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-mono text-[11px] text-[#71717A]">
                      <span>
                        {new Date(item.timestamp).toLocaleTimeString('ru-RU', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      <span className="text-[#EA580C]">
                        {item.mode === 'all'
                          ? 'Исправить всё'
                          : item.mode === 'spelling'
                            ? 'Орфография'
                            : 'Пунктуация'}
                      </span>
                      <span>· замечаний: {item.issuesCount}</span>
                    </div>
                    <p className="text-xs text-[#18181B] dark:text-[#F4F4F5] truncate mt-0.5">
                      {item.snippet}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeText(item.fullText, true);
                      setActiveMode(null);
                      setIssues([]);
                      onNotify('Текст восстановлен из истории');
                    }}
                    className="px-2.5 py-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] shrink-0"
                  >
                    Открыть
                  </button>
                </li>
              ))}
            </ul>
          )}

          {customDict.length > 0 && (
            <div className="px-4 py-3 border-t border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0]/50 dark:bg-[#111113]/50">
              <div className="text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] mb-2">
                Личный словарь ({customDict.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {customDict.map((w) => (
                  <span
                    key={w}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] font-mono text-[11px] text-[#18181B] dark:text-[#F4F4F5]"
                  >
                    {w}
                    <button
                      type="button"
                      aria-label={`Удалить ${w} из словаря`}
                      onClick={() => {
                        setCustomDict((prev) => {
                          const next = prev.filter((item) => item !== w);
                          saveStorageArray(DICT_STORAGE_KEY, next);
                          return next;
                        });
                      }}
                      className="text-[#71717A] hover:text-red-500"
                    >
                      <X className="w-3 h-3" strokeWidth={1.5} />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
