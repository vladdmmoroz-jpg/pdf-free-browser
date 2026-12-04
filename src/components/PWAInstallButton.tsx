import {useState} from 'react';
import {Download, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="w-full flex items-center justify-between px-2.5 py-2 text-xs font-medium rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] transition-colors active:scale-[0.99] whitespace-nowrap"
      >
        <span className="flex items-center gap-2">
          <Download className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
          Установить PWA
        </span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-medium rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] transition-colors active:scale-[0.99] whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
          На экран «Домой»
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Установка Верстака на iOS"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] p-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5]">
                  Установка на iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Закрыть инструкцию"
                  className="p-1 rounded-[6px] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]"
                >
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>
              <ol className="space-y-2 text-xs text-[#52525B] dark:text-[#A1A1AA] list-decimal list-inside">
                <li>Нажмите кнопку «Поделиться» в нижней панели Safari.</li>
                <li>Выберите пункт «На экран „Домой“».</li>
                <li>После установки Верстак будет работать полностью офлайн.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full py-2 px-3 rounded-[6px] bg-[#EA580C] text-white text-xs font-medium hover:bg-[#D44D08] active:scale-[0.99] transition-colors"
              >
                Понятно
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
