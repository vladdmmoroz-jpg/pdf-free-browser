import {useState} from 'react';
import {Moon, Search, ShieldCheck, Sun} from 'lucide-react';
import type {ThemeMode, ToolMeta} from '../types';

interface TopBarProps {
  tool: ToolMeta;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenCommandPalette: () => void;
}

export function TopBar({tool, theme, onToggleTheme, onOpenCommandPalette}: TopBarProps) {
  const [showPrivacyInfo, setShowPrivacyInfo] = useState(false);

  return (
    <header className="h-14 px-4 md:px-6 border-b border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] flex items-center justify-between gap-4 shrink-0">
      {/* Left: Tool Heading */}
      <div className="min-w-0 flex items-baseline gap-3">
        <div className="md:hidden w-5 h-5 rounded-[5px] bg-[#EA580C] flex items-center justify-center shrink-0 self-center" aria-hidden="true">
          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none">
            <rect x="4" y="6.5" width="16" height="2.6" rx="0.8" fill="#111113" />
            <rect x="6.5" y="9" width="2.4" height="8.5" rx="0.6" fill="#111113" />
            <rect x="15.1" y="9" width="2.4" height="8.5" rx="0.6" fill="#111113" />
            <rect x="8.9" y="13" width="6.2" height="1.9" rx="0.4" fill="#111113" />
          </svg>
        </div>
        <h1 className="text-[15px] md:text-base font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] truncate">
          {tool.label}
        </h1>
        <span className="hidden lg:inline text-xs text-[#71717A] dark:text-[#A1A1AA] truncate">
          {tool.description}
        </span>
      </div>

      {/* Right: Local Environment Status Indicator + Mobile utility buttons */}
      <div className="flex items-center gap-2 shrink-0">
        <div
          className="relative"
          onMouseEnter={() => setShowPrivacyInfo(true)}
          onMouseLeave={() => setShowPrivacyInfo(false)}
        >
          <button
            type="button"
            onClick={() => setShowPrivacyInfo((v) => !v)}
            onFocus={() => setShowPrivacyInfo(true)}
            onBlur={() => setShowPrivacyInfo(false)}
            aria-expanded={showPrivacyInfo}
            aria-label="Справка о локальной среде"
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs text-[#18181B] dark:text-[#F4F4F5] hover:border-[#10B981]/60 transition-colors whitespace-nowrap"
          >
            <span className="w-2 h-2 rounded-full bg-[#10B981] shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline font-medium">Локальная среда</span>
            <span className="hidden sm:inline text-[#A1A1AA]" aria-hidden="true">
              •
            </span>
            <span className="hidden sm:inline text-[#52525B] dark:text-[#A1A1AA]">
              Без отправки в сеть
            </span>
            <span className="sm:hidden font-medium">Локально</span>
          </button>

          {showPrivacyInfo && (
            <div
              role="tooltip"
              className="absolute right-0 top-full mt-2 w-72 rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] p-3.5 z-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[#18181B] dark:text-[#F4F4F5] mb-1.5">
                <ShieldCheck className="w-4 h-4 text-[#10B981] shrink-0" strokeWidth={1.5} />
                <span>Обработка только в вашем браузере</span>
              </div>
              <p className="text-xs leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                Файлы, тексты, пароли и токены не покидают устройство. Сжатие картинок, сборка PDF,
                парсинг JSON и вычисление SHA-хешей работают через локальные API браузера — даже без
                интернета.
              </p>
            </div>
          )}
        </div>

        {/* Mobile Quick Search & Theme Switch */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Поиск команд"
          className="md:hidden p-2 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-[#18181B] dark:text-[#F4F4F5]"
        >
          <Search className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
          className="md:hidden p-2 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-[#18181B] dark:text-[#F4F4F5]"
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-[#EA580C]" strokeWidth={1.5} />
          ) : (
            <Moon className="w-4 h-4 text-[#EA580C]" strokeWidth={1.5} />
          )}
        </button>
      </div>
    </header>
  );
}
