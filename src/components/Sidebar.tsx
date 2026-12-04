import {
  Image,
  FileText,
  Type,
  Braces,
  KeyRound,
  Search,
  Sun,
  Moon,
} from 'lucide-react';
import {TOOLS, type ThemeMode, type ToolId} from '../types';
import {PWAInstallButton} from './PWAInstallButton';

interface SidebarProps {
  activeTool: ToolId;
  onSelectTool: (id: ToolId) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenCommandPalette: () => void;
}

const TOOL_ICONS: Record<ToolId, typeof Image> = {
  images: Image,
  pdf: FileText,
  text: Type,
  data: Braces,
  crypto: KeyRound,
};

export function Sidebar({
  activeTool,
  onSelectTool,
  theme,
  onToggleTheme,
  onOpenCommandPalette,
}: SidebarProps) {
  return (
    <>
      {/* Desktop Sidebar (220px) */}
      <aside className="hidden md:flex md:flex-col md:w-[220px] md:shrink-0 h-[100dvh] sticky top-0 border-r border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B]">
        {/* Brand */}
        <div className="h-14 px-4 flex items-center gap-2.5 border-b border-[#E4E4E7] dark:border-[#27272A] shrink-0">
          <div className="w-6 h-6 rounded-[6px] bg-[#EA580C] flex items-center justify-center shrink-0" aria-hidden="true">
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none">
              <rect x="4" y="6.5" width="16" height="2.6" rx="0.8" fill="#111113" />
              <rect x="6.5" y="9" width="2.4" height="8.5" rx="0.6" fill="#111113" />
              <rect x="15.1" y="9" width="2.4" height="8.5" rx="0.6" fill="#111113" />
              <rect x="8.9" y="13" width="6.2" height="1.9" rx="0.4" fill="#111113" />
            </svg>
          </div>
          <span className="text-[15px] font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] whitespace-nowrap">
            Верстак
          </span>
        </div>

        {/* Quick Search Trigger */}
        <div className="p-3 border-b border-[#E4E4E7] dark:border-[#27272A]">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            aria-label="Открыть быстрый поиск команд"
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs text-[#52525B] dark:text-[#A1A1AA] hover:border-[#EA580C] hover:text-[#18181B] dark:hover:text-[#F4F4F5] transition-colors active:scale-[0.99]"
          >
            <span className="flex items-center gap-2 truncate">
              <Search className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
              <span>Команды…</span>
            </span>
            <kbd className="font-mono text-[10px] px-1 py-0.5 rounded-[4px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#71717A] dark:text-[#A1A1AA] shrink-0">
              Ctrl K
            </kbd>
          </button>
        </div>

        {/* Navigation Links */}
        <nav aria-label="Инструменты" className="flex-1 p-2.5 space-y-1 overflow-y-auto">
          {TOOLS.map((tool) => {
            const Icon = TOOL_ICONS[tool.id];
            const isActive = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onSelectTool(tool.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[6px] text-sm transition-colors active:scale-[0.99] whitespace-nowrap ${
                  isActive
                    ? 'bg-[#EA580C] text-white font-medium'
                    : 'text-[#52525B] dark:text-[#A1A1AA] hover:bg-[#F5F4F0] dark:hover:bg-[#111113] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                  <span className="truncate">{tool.label}</span>
                </span>
                <kbd
                  className={`font-mono text-[11px] w-5 h-5 flex items-center justify-center rounded-[4px] border shrink-0 ${
                    isActive
                      ? 'border-white/30 bg-white/15 text-white'
                      : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-[#71717A] dark:text-[#A1A1AA]'
                  }`}
                >
                  {tool.shortcut}
                </kbd>
              </button>
            );
          })}
        </nav>

        {/* Footer Controls */}
        <div className="p-3 border-t border-[#E4E4E7] dark:border-[#27272A] space-y-2 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
            className="w-full flex items-center justify-between px-2.5 py-2 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] transition-colors active:scale-[0.99]"
          >
            <span className="flex items-center gap-2">
              {theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
              ) : (
                <Moon className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
              )}
              <span>{theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}</span>
            </span>
            <span className="font-mono text-[10px] text-[#71717A] dark:text-[#A1A1AA]">
              {theme === 'dark' ? 'DARK' : 'LIGHT'}
            </span>
          </button>
        </div>
      </aside>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Мобильная навигация"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 min-h-[58px] pb-[env(safe-area-inset-bottom)] border-t border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] grid grid-cols-5"
      >
        {TOOLS.map((tool) => {
          const Icon = TOOL_ICONS[tool.id];
          const isActive = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onSelectTool(tool.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-1 h-[58px] transition-colors active:scale-[0.99] ${
                isActive
                  ? 'text-[#EA580C]'
                  : 'text-[#52525B] dark:text-[#A1A1AA]'
              }`}
            >
              <Icon className="w-4 h-4" strokeWidth={isActive ? 2 : 1.5} />
              <span className="text-[10px] font-medium leading-none truncate max-w-full px-1">
                {tool.shortLabel}
              </span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
