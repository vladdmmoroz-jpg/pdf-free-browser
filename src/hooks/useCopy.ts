import {useCallback} from 'react';

export function useCopy(onNotify: (message: string) => void) {
  return useCallback(
    async (text: string, customMessage = 'Скопировано в буфер') => {
      if (!text) return false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.left = '-9999px';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        }
        onNotify(customMessage);
        return true;
      } catch {
        onNotify('Не удалось скопировать в буфер');
        return false;
      }
    },
    [onNotify],
  );
}
