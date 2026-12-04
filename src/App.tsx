import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Sidebar} from './components/Sidebar';
import {TopBar} from './components/TopBar';
import {CommandPalette} from './components/CommandPalette';
import {Toast} from './components/Toast';
import {ImagesTool} from './tools/ImagesTool';
import {PdfTool, type PdfSubTab} from './tools/PdfTool';
import {TextTool, type TextSubTab} from './tools/TextTool';
import {DataTool} from './tools/DataTool';
import {CryptoTool} from './tools/CryptoTool';
import {TOOLS, type CommandItem, type ThemeMode, type ToolId} from './types';

function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem('verstak-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage restriction
  }
  return 'dark';
}

export default function App() {
  const [activeTool, setActiveTool] = useState<ToolId>('images');
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Command palette cross-tool triggers
  const [imageSampleSignal, setImageSampleSignal] = useState(0);
  const [pdfSubTab, setPdfSubTab] = useState<PdfSubTab>('photos');
  const [textSubTab, setTextSubTab] = useState<TextSubTab>('spelling');
  const [dataSubTab, setDataSubTab] = useState<'structured' | 'tokens'>('structured');
  const [cryptoRegenSignal, setCryptoRegenSignal] = useState(0);

  const notify = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Sync dark/light class on <html> and theme-color meta tag
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#111113' : '#F5F4F0');
    }
    try {
      localStorage.setItem('verstak-theme', theme);
    } catch {
      // Ignore storage restriction
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Global keyboard shortcuts: Ctrl+K / Cmd+K and 1-5 tool switching
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'k' || e.code === 'KeyK')) {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey || paletteOpen) return;

      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditing) return;

      const matched = TOOLS.find((t) => t.shortcut === e.key);
      if (matched) {
        e.preventDefault();
        setActiveTool(matched.id);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paletteOpen]);

  const commands = useMemo<CommandItem[]>(
    () => [
      ...TOOLS.map((t) => ({
        id: `tool-${t.id}`,
        title: `Открыть: ${t.label}`,
        group: 'Раздел',
        shortcut: t.shortcut,
        keywords: `${t.label} ${t.description} ${t.id}`,
        onSelect: () => setActiveTool(t.id),
      })),
      {
        id: 'act-img-sample',
        title: 'Загрузить тестовое изображение для сжатия',
        group: 'Картинки',
        keywords: 'сжатие фото webp jpeg exif пример',
        onSelect: () => {
          setActiveTool('images');
          setImageSampleSignal((n) => n + 1);
        },
      },
      {
        id: 'act-pdf-photos',
        title: 'Создать PDF из фото с фильтром последовательности',
        group: 'PDF',
        keywords: 'фото pdf создать собрать картинки порядок последовательность',
        onSelect: () => {
          setPdfSubTab('photos');
          setActiveTool('pdf');
        },
      },
      {
        id: 'act-pdf-compress',
        title: 'Сжать PDF-файл',
        group: 'PDF',
        keywords: 'сжать сжатие уменьшить вес compress pdf dpi',
        onSelect: () => {
          setPdfSubTab('compress');
          setActiveTool('pdf');
        },
      },
      {
        id: 'act-pdf-merge',
        title: 'Склеить несколько PDF в один файл',
        group: 'PDF',
        keywords: 'склейка объединить merge pdf',
        onSelect: () => {
          setPdfSubTab('merge');
          setActiveTool('pdf');
        },
      },
      {
        id: 'act-pdf-extract',
        title: 'Вытащить выбранные страницы из PDF',
        group: 'PDF',
        keywords: 'разбор страницы диапазон extract split pdf',
        onSelect: () => {
          setPdfSubTab('extract');
          setActiveTool('pdf');
        },
      },
      {
        id: 'act-text-spelling',
        title: 'Проверить орфографию и пунктуацию',
        group: 'Текст',
        keywords: 'орфография пунктуация ошибки запятые ё текстовод',
        onSelect: () => {
          setTextSubTab('spelling');
          setActiveTool('text');
        },
      },
      {
        id: 'act-text-diff',
        title: 'Сравнить два текста (Diff)',
        group: 'Текст',
        keywords: 'сравнение diff отличия версии текст',
        onSelect: () => {
          setTextSubTab('diff');
          setActiveTool('text');
        },
      },
      {
        id: 'act-data-jwt',
        title: 'Разобрать JWT-токен / Base64 / URL',
        group: 'Данные',
        keywords: 'jwt token base64 url декодер',
        onSelect: () => {
          setDataSubTab('tokens');
          setActiveTool('data');
        },
      },
      {
        id: 'act-crypto-pw',
        title: 'Сгенерировать новый пароль',
        group: 'Ключи',
        keywords: 'пароль энтропия uuid nanoid sha256 sha512',
        onSelect: () => {
          setActiveTool('crypto');
          setCryptoRegenSignal((n) => n + 1);
        },
      },
      {
        id: 'act-theme',
        title: theme === 'dark' ? 'Переключить на светлую тему' : 'Переключить на тёмную тему',
        group: 'Вид',
        keywords: 'тема светлая тёмная dark light',
        onSelect: toggleTheme,
      },
    ],
    [theme, toggleTheme],
  );

  const currentToolMeta = useMemo(
    () => TOOLS.find((t) => t.id === activeTool) ?? TOOLS[0],
    [activeTool],
  );

  return (
    <div className="min-h-[100dvh] flex bg-[#F5F4F0] text-[#18181B] dark:bg-[#111113] dark:text-[#F4F4F5]">
      <Sidebar
        activeTool={activeTool}
        onSelectTool={setActiveTool}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenCommandPalette={() => setPaletteOpen(true)}
      />

      <div className="flex-1 min-w-0 flex flex-col min-h-[100dvh]">
        <TopBar
          tool={currentToolMeta}
          theme={theme}
          onToggleTheme={toggleTheme}
          onOpenCommandPalette={() => setPaletteOpen(true)}
        />

        <main className="flex-1 p-4 md:p-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-8 max-w-[1360px] w-full mx-auto">
          {activeTool === 'images' && (
            <ImagesTool onNotify={notify} sampleSignal={imageSampleSignal} />
          )}
          {activeTool === 'pdf' && <PdfTool onNotify={notify} initialSubTab={pdfSubTab} />}
          {activeTool === 'text' && (
            <TextTool onNotify={notify} initialSubTab={textSubTab} />
          )}
          {activeTool === 'data' && (
            <DataTool onNotify={notify} initialSubTab={dataSubTab} />
          )}
          {activeTool === 'crypto' && (
            <CryptoTool onNotify={notify} regenSignal={cryptoRegenSignal} />
          )}
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        commands={commands}
      />
      <Toast message={toastMessage} />
    </div>
  );
}
