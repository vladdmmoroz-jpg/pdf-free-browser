import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  CheckCircle2,
  Copy,
  FileUp,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import {
  compareHashes,
  computeHashHex,
  generateIdBatch,
  generateSecurePassword,
  type PasswordOptions,
} from '../utils/cryptoTools';
import {formatBytes} from '../utils/format';
import {useCopy} from '../hooks/useCopy';

interface CryptoToolProps {
  onNotify: (msg: string) => void;
  regenSignal?: number;
}

export function CryptoTool({onNotify, regenSignal}: CryptoToolProps) {
  const copy = useCopy(onNotify);

  // Password Generator State
  const [pwOptions, setPwOptions] = useState<PasswordOptions>({
    length: 20,
    uppercase: true,
    lowercase: true,
    digits: true,
    symbols: true,
    excludeAmbiguous: true,
  });
  const [pwResult, setPwResult] = useState(() =>
    generateSecurePassword({
      length: 20,
      uppercase: true,
      lowercase: true,
      digits: true,
      symbols: true,
      excludeAmbiguous: true,
    }),
  );

  const regeneratePassword = useCallback((opts: PasswordOptions) => {
    setPwResult(generateSecurePassword(opts));
  }, []);

  const updatePwOption = <K extends keyof PasswordOptions>(key: K, value: PasswordOptions[K]) => {
    const next = {...pwOptions, [key]: value};
    // Ensure at least one charset remains active
    if (!next.uppercase && !next.lowercase && !next.digits && !next.symbols) {
      return;
    }
    setPwOptions(next);
    regeneratePassword(next);
  };

  const lastRegen = useRef(0);
  useEffect(() => {
    if (regenSignal && regenSignal !== lastRegen.current) {
      lastRegen.current = regenSignal;
      regeneratePassword(pwOptions);
    }
  }, [regenSignal, pwOptions, regeneratePassword]);

  // UUID / NanoID Batch State
  const [idType, setIdType] = useState<'uuid' | 'nanoid'>('uuid');
  const [idCount, setIdCount] = useState<number>(8);
  const [nanoLength, setNanoLength] = useState<number>(21);
  const [ids, setIds] = useState<string[]>(() => generateIdBatch('uuid', 8, 21));

  const regenerateIds = (type = idType, count = idCount, len = nanoLength) => {
    setIds(generateIdBatch(type, count, len));
  };

  // Checksums (SHA-256 / SHA-512)
  const [hashMode, setHashMode] = useState<'text' | 'file'>('text');
  const [hashText, setHashText] = useState('Верстак — локальная проверка контрольных сумм');
  const [hashFileInfo, setHashFileInfo] = useState<{name: string; size: number} | null>(null);
  const [sha256, setSha256] = useState('');
  const [sha512, setSha512] = useState('');
  const [isHashing, setIsHashing] = useState(false);
  const [verifyInput, setVerifyInput] = useState('');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const hashRunIdRef = useRef(0);

  useEffect(() => {
    if (hashMode !== 'text') return;
    const runId = ++hashRunIdRef.current;
    void (async () => {
      const [h256, h512] = await Promise.all([
        computeHashHex(hashText, 'SHA-256'),
        computeHashHex(hashText, 'SHA-512'),
      ]);
      if (hashRunIdRef.current === runId) {
        setSha256(h256);
        setSha512(h512);
        setIsHashing(false);
      }
    })();
    return () => {
      hashRunIdRef.current++;
    };
  }, [hashText, hashMode]);

  const handleHashFile = async (file: File) => {
    const runId = ++hashRunIdRef.current;
    setHashMode('file');
    setHashFileInfo({name: file.name, size: file.size});
    setIsHashing(true);
    try {
      const buf = await file.arrayBuffer();
      if (hashRunIdRef.current !== runId) return;
      const [h256, h512] = await Promise.all([
        computeHashHex(buf, 'SHA-256'),
        computeHashHex(buf, 'SHA-512'),
      ]);
      if (hashRunIdRef.current !== runId) return;
      setSha256(h256);
      setSha512(h512);
      onNotify(`Хеши вычислены для ${file.name}`);
    } catch {
      if (hashRunIdRef.current === runId) {
        onNotify('Не удалось прочитать файл');
      }
    } finally {
      if (hashRunIdRef.current === runId) {
        setIsHashing(false);
      }
    }
  };

  const verifyStatus = useMemo(() => {
    const trimmed = verifyInput.trim();
    if (!trimmed) return {state: 'empty' as const, matchedAlgo: null};
    if (compareHashes(sha256, trimmed) === 'match') {
      return {state: 'match' as const, matchedAlgo: 'SHA-256'};
    }
    if (compareHashes(sha512, trimmed) === 'match') {
      return {state: 'match' as const, matchedAlgo: 'SHA-512'};
    }
    return {state: 'mismatch' as const, matchedAlgo: null};
  }, [verifyInput, sha256, sha512]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Panel 1: Cryptographic Password Generator */}
        <section
          aria-label="Генератор паролей"
          className="lg:col-span-6 rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] p-4 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5]">
                Генератор паролей
              </h2>
              <p className="text-[11px] font-mono text-[#71717A] dark:text-[#A1A1AA]">
                window.crypto.getRandomValues()
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => regeneratePassword(pwOptions)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                Новый
              </button>
              <button
                type="button"
                onClick={() => void copy(pwResult.password, 'Пароль скопирован в буфер')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs font-medium active:scale-[0.99] transition-colors"
              >
                <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                Копировать
              </button>
            </div>
          </div>

          {/* Password Output Box */}
          <div className="p-3.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113]">
            <div
              data-testid="generated-password"
              className="font-mono text-base sm:text-lg font-medium tracking-wide text-[#18181B] dark:text-[#F4F4F5] break-all select-all"
            >
              {pwResult.password}
            </div>
          </div>

          {/* Real Entropy Readout */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums">
              <span className="text-[#52525B] dark:text-[#A1A1AA]">
                Энтропия: <strong className="text-[#18181B] dark:text-[#F4F4F5]">{pwResult.entropyBits} бит</strong>{' '}
                (алфавит {pwResult.poolSize})
              </span>
              <span
                className={`font-medium ${
                  pwResult.strengthLevel >= 3
                    ? 'text-[#10B981]'
                    : pwResult.strengthLevel === 2
                      ? 'text-[#EA580C]'
                      : 'text-red-500'
                }`}
              >
                {pwResult.strengthLabel}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 h-1.5">
              {[1, 2, 3, 4].map((seg) => {
                const active = seg <= pwResult.strengthLevel;
                const color =
                  pwResult.strengthLevel >= 3
                    ? 'bg-[#10B981]'
                    : pwResult.strengthLevel === 2
                      ? 'bg-[#EA580C]'
                      : 'bg-red-500';
                return (
                  <div
                    key={seg}
                    className={`rounded-[2px] ${
                      active ? color : 'bg-[#E4E4E7] dark:bg-[#27272A]'
                    }`}
                  />
                );
              })}
            </div>
          </div>

          {/* Length Slider */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="pw-length"
                className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]"
              >
                Длина пароля
              </label>
              <span className="font-mono text-xs font-semibold tabular-nums text-[#18181B] dark:text-[#F4F4F5]">
                {pwOptions.length} симв.
              </span>
            </div>
            <input
              id="pw-length"
              type="range"
              min={8}
              max={64}
              value={pwOptions.length}
              onChange={(e) => updatePwOption('length', Number(e.target.value))}
              className="w-full cursor-pointer"
            />
          </div>

          {/* Charset Switches */}
          <div className="grid grid-cols-2 gap-2 text-xs">
            {(
              [
                {key: 'uppercase', label: 'Заглавные (A–Z)'},
                {key: 'lowercase', label: 'Строчные (a–z)'},
                {key: 'digits', label: 'Цифры (0–9)'},
                {key: 'symbols', label: 'Символы (!@#$)'},
              ] as const
            ).map((opt) => (
              <label
                key={opt.key}
                className="flex items-center gap-2 px-2.5 py-2 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] cursor-pointer select-none text-[#18181B] dark:text-[#F4F4F5]"
              >
                <input
                  type="checkbox"
                  checked={pwOptions[opt.key]}
                  onChange={(e) => updatePwOption(opt.key, e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#EA580C]"
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer select-none text-[#52525B] dark:text-[#A1A1AA]">
            <input
              type="checkbox"
              checked={pwOptions.excludeAmbiguous}
              onChange={(e) => updatePwOption('excludeAmbiguous', e.target.checked)}
              className="w-3.5 h-3.5 accent-[#EA580C]"
            />
            <span>Исключить похожие символы (0 / O, l / 1 / I)</span>
          </label>
        </section>

        {/* Panel 2: UUID v4 & NanoID Generator */}
        <section
          aria-label="Генератор UUID и NanoID"
          className="lg:col-span-6 rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] p-4 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex p-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113]">
              <button
                type="button"
                onClick={() => {
                  setIdType('uuid');
                  regenerateIds('uuid', idCount, nanoLength);
                }}
                className={`px-2.5 py-1 text-xs font-mono font-medium rounded-[4px] transition-colors ${
                  idType === 'uuid'
                    ? 'bg-[#EA580C] text-white'
                    : 'text-[#52525B] dark:text-[#A1A1AA]'
                }`}
              >
                UUID v4
              </button>
              <button
                type="button"
                onClick={() => {
                  setIdType('nanoid');
                  regenerateIds('nanoid', idCount, nanoLength);
                }}
                className={`px-2.5 py-1 text-xs font-mono font-medium rounded-[4px] transition-colors ${
                  idType === 'nanoid'
                    ? 'bg-[#EA580C] text-white'
                    : 'text-[#52525B] dark:text-[#A1A1AA]'
                }`}
              >
                NanoID
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => regenerateIds()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                Обновить
              </button>
              <button
                type="button"
                onClick={() => void copy(ids.join('\n'), `Скопировано ${ids.length} шт.`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs font-medium active:scale-[0.99] transition-colors"
              >
                <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                Всё списком
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <label htmlFor="id-count" className="text-[#52525B] dark:text-[#A1A1AA]">
                  Количество
                </label>
                <span className="font-mono font-semibold tabular-nums text-[#18181B] dark:text-[#F4F4F5]">
                  {idCount}
                </span>
              </div>
              <input
                id="id-count"
                type="range"
                min={1}
                max={50}
                value={idCount}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setIdCount(next);
                  regenerateIds(idType, next, nanoLength);
                }}
                className="w-full cursor-pointer"
              />
            </div>

            {idType === 'nanoid' ? (
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="nano-len" className="text-[#52525B] dark:text-[#A1A1AA]">
                    Длина NanoID
                  </label>
                  <span className="font-mono font-semibold tabular-nums text-[#18181B] dark:text-[#F4F4F5]">
                    {nanoLength}
                  </span>
                </div>
                <input
                  id="nano-len"
                  type="range"
                  min={8}
                  max={36}
                  value={nanoLength}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setNanoLength(next);
                    regenerateIds('nanoid', idCount, next);
                  }}
                  className="w-full cursor-pointer"
                />
              </div>
            ) : (
              <div className="flex items-end pb-1 font-mono text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                RFC 4122 · 122 бита случайности
              </div>
            )}
          </div>

          <ul
            data-testid="id-batch-list"
            className="rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] divide-y divide-[#E4E4E7] dark:divide-[#27272A] max-h-[246px] overflow-y-auto"
          >
            {ids.map((id, idx) => (
              <li key={`${id}-${idx}`}>
                <button
                  type="button"
                  onClick={() => void copy(id)}
                  className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-[#FFFFFF] dark:hover:bg-[#18181B] transition-colors group"
                >
                  <span className="flex items-center gap-2.5 min-w-0 font-mono text-xs tabular-nums">
                    <span className="text-[#71717A] w-5 text-right shrink-0">{idx + 1}</span>
                    <span className="text-[#18181B] dark:text-[#F4F4F5] truncate">{id}</span>
                  </span>
                  <Copy
                    className="w-3.5 h-3.5 text-[#71717A] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 shrink-0 transition-opacity"
                    strokeWidth={1.5}
                  />
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Panel 3: SHA-256 & SHA-512 Checksums */}
      <section
        aria-label="Контрольные суммы SHA-256 и SHA-512"
        className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] p-4 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5]">
              Контрольные суммы (SHA-256 / SHA-512)
            </h2>
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
              Вычисляются через Web Crypto API для строки или любого локального файла
            </p>
          </div>

          <div className="inline-flex p-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113]">
            <button
              type="button"
              onClick={() => setHashMode('text')}
              className={`px-3 py-1 text-xs font-medium rounded-[4px] transition-colors ${
                hashMode === 'text'
                  ? 'bg-[#EA580C] text-white'
                  : 'text-[#52525B] dark:text-[#A1A1AA]'
              }`}
            >
              Текст
            </button>
            <button
              type="button"
              onClick={() => setHashMode('file')}
              className={`px-3 py-1 text-xs font-medium rounded-[4px] transition-colors ${
                hashMode === 'file'
                  ? 'bg-[#EA580C] text-white'
                  : 'text-[#52525B] dark:text-[#A1A1AA]'
              }`}
            >
              Файл
            </button>
          </div>
        </div>

        {hashMode === 'text' ? (
          <textarea
            value={hashText}
            onChange={(e) => setHashText(e.target.value)}
            rows={3}
            placeholder="Введите текст для расчёта контрольных сумм…"
            aria-label="Текст для хеширования"
            className="w-full p-3 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] font-mono text-xs text-[#18181B] dark:text-[#F4F4F5] focus:outline-none focus:border-[#EA580C]"
          />
        ) : (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingFile(true);
            }}
            onDragLeave={() => setIsDraggingFile(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingFile(false);
              const f = e.dataTransfer.files[0];
              if (f) void handleHashFile(f);
            }}
            className={`p-5 rounded-[6px] border border-dashed flex flex-col sm:flex-row items-center justify-between gap-3 transition-colors ${
              isDraggingFile
                ? 'border-[#EA580C] bg-[#EA580C]/5'
                : 'border-[#D4D4D8] dark:border-[#3F3F46] bg-[#F5F4F0] dark:bg-[#111113]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              aria-label="Выбрать файл для расчёта хеша"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleHashFile(f);
                e.target.value = '';
              }}
            />
            <div className="flex items-center gap-3">
              <FileUp className="w-5 h-5 text-[#EA580C] shrink-0" strokeWidth={1.5} />
              <div className="text-xs">
                {hashFileInfo ? (
                  <>
                    <p className="font-medium text-[#18181B] dark:text-[#F4F4F5]">
                      {hashFileInfo.name}
                    </p>
                    <p className="font-mono text-[#71717A] tabular-nums">
                      {formatBytes(hashFileInfo.size)}
                      {isHashing ? ' · расчёт…' : ' · готово'}
                    </p>
                  </>
                ) : (
                  <p className="text-[#52525B] dark:text-[#A1A1AA]">
                    Перетащите файл сюда, чтобы вычислить SHA-256 и SHA-512 локально
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3 py-1.5 rounded-[6px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs font-medium active:scale-[0.99] transition-colors whitespace-nowrap"
            >
              Выбрать файл
            </button>
          </div>
        )}

        {/* Hash Readouts */}
        <div className="space-y-2.5">
          {(
            [
              {label: 'SHA-256', value: sha256, testId: 'sha256-output'},
              {label: 'SHA-512', value: sha512, testId: 'sha512-output'},
            ] as const
          ).map((item) => (
            <div
              key={item.label}
              className="flex flex-col sm:flex-row sm:items-center gap-2 p-2.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113]"
            >
              <span className="font-mono text-[11px] font-semibold text-[#EA580C] w-16 shrink-0">
                {item.label}
              </span>
              <code
                data-testid={item.testId}
                className="flex-1 font-mono text-xs text-[#18181B] dark:text-[#F4F4F5] break-all select-all"
              >
                {isHashing ? 'Вычисление…' : item.value || '—'}
              </code>
              <button
                type="button"
                disabled={!item.value}
                onClick={() => void copy(item.value, `${item.label} скопирован в буфер`)}
                aria-label={`Скопировать ${item.label}`}
                className="self-end sm:self-auto px-2.5 py-1 rounded-[4px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[11px] font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] disabled:opacity-40 whitespace-nowrap"
              >
                Копировать
              </button>
            </div>
          ))}
        </div>

        {/* Hash Verification Input */}
        <div className="pt-2 border-t border-[#E4E4E7] dark:border-[#27272A] flex flex-col sm:flex-row sm:items-center gap-2.5">
          <label
            htmlFor="hash-verify"
            className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] whitespace-nowrap"
          >
            Сверить с эталоном:
          </label>
          <input
            id="hash-verify"
            type="text"
            value={verifyInput}
            onChange={(e) => setVerifyInput(e.target.value)}
            placeholder="Вставьте ожидаемый SHA-256 или SHA-512…"
            className="flex-1 h-8 px-2.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] font-mono text-xs text-[#18181B] dark:text-[#F4F4F5] focus:outline-none focus:border-[#EA580C]"
          />
          {verifyStatus.state === 'match' && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#10B981] whitespace-nowrap">
              <CheckCircle2 className="w-4 h-4" strokeWidth={1.75} />
              Совпадает ({verifyStatus.matchedAlgo})
            </span>
          )}
          {verifyStatus.state === 'mismatch' && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-500 whitespace-nowrap">
              <XCircle className="w-4 h-4" strokeWidth={1.75} />
              Не совпадает
            </span>
          )}
          {verifyStatus.state === 'empty' && (
            <span className="inline-flex items-center gap-1.5 text-xs text-[#71717A] whitespace-nowrap">
              <ShieldAlert className="w-3.5 h-3.5" strokeWidth={1.5} />
              Ожидание хеша
            </span>
          )}
        </div>
      </section>
    </div>
  );
}
