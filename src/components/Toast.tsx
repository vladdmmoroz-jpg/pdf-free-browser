import {CheckCircle2} from 'lucide-react';

interface ToastProps {
  message: string | null;
}

export function Toast({message}: ToastProps) {
  if (!message) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-[62px] inset-x-4 md:top-auto md:left-auto md:bottom-5 md:right-6 z-50 flex items-center gap-2 px-3.5 py-2 rounded-[6px] border border-[#10B981]/50 bg-[#FFFFFF] dark:bg-[#18181B] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5]"
    >
      <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" strokeWidth={1.5} />
      <span>{message}</span>
    </div>
  );
}
