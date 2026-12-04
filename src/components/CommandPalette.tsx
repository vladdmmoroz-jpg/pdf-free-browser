import {useEffect, useMemo, useRef, useState} from 'react';
import {CornerDownLeft, Search, X} from 'lucide-react';
import type {CommandItem} from '../types';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  commands: CommandItem[];
}

export function CommandPalette({open, onClose, commands}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('ru-RU');
    if (!q) return commands;
    return commands.filter(
      (cmd) =>
        cmd.title.toLocaleLowerCase('ru-RU').includes(q) ||
        cmd.group.toLocaleLowerCase('ru-RU').includes(q) ||
        cmd.keywords.toLocaleLowerCase('ru-RU').includes(q),
    );
  }, [commands, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      filtered[activeIndex].onSelect();
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Быстрый поиск команд"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-[12vh] px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 px-3.5 py-3 border-b border-[#E4E4E7] dark:border-[#27272A]">
          <Search className="w-4 h-4 text-[#71717A] dark:text-[#A1A1AA] shrink-0" strokeWidth={1.5} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск инструмента или действия…"
            aria-label="Поиск инструмента или действия"
            className="w-full bg-transparent text-sm text-[#18181B] dark:text-[#F4F4F5] placeholder:text-[#71717A] dark:placeholder:text-[#71717A] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть поиск"
            className="p-1 rounded-[6px] text-[#71717A] hover:text-[#18181B] dark:hover:text-[#F4F4F5]"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="max-h-[340px] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#71717A] dark:text-[#A1A1AA]">
              Ничего не найдено по запросу «{query}»
            </div>
          ) : (
            <ul role="listbox" aria-label="Доступные команды" className="space-y-0.5">
              {filtered.map((cmd, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <li key={cmd.id} role="option" aria-selected={isActive}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        cmd.onSelect();
                        onClose();
                      }}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-[6px] text-left transition-colors ${
                        isActive
                          ? 'bg-[#EA580C] text-white'
                          : 'text-[#18181B] dark:text-[#F4F4F5] hover:bg-[#F5F4F0] dark:hover:bg-[#27272A]/70'
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        <span
                          className={`text-[11px] font-mono shrink-0 ${
                            isActive ? 'text-white/80' : 'text-[#71717A] dark:text-[#A1A1AA]'
                          }`}
                        >
                          {cmd.group}
                        </span>
                        <span className="text-sm font-medium truncate">{cmd.title}</span>
                      </div>
                      {cmd.shortcut ? (
                        <kbd
                          className={`font-mono text-[11px] px-1.5 py-0.5 rounded-[4px] border shrink-0 ${
                            isActive
                              ? 'border-white/30 bg-white/15 text-white'
                              : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-[#71717A] dark:text-[#A1A1AA]'
                          }`}
                        >
                          {cmd.shortcut}
                        </kbd>
                      ) : isActive ? (
                        <CornerDownLeft className="w-3.5 h-3.5 text-white/80 shrink-0" strokeWidth={1.5} />
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between px-3.5 py-2 border-t border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-[11px] text-[#71717A] dark:text-[#A1A1AA] font-mono">
          <span>↑↓ навигация · Enter выбор</span>
          <span>Esc закрыть</span>
        </div>
      </div>
    </div>
  );
}
