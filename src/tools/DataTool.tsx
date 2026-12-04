import {useEffect, useMemo, useState} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Minimize2,
  AlignLeft,
  Table,
  FileCode2,
  FileInput,
} from 'lucide-react';
import {
  csvToJson,
  decodeBase64Utf8,
  decodeJwtToken,
  decodeUrlSafe,
  encodeBase64Utf8,
  formatJson,
  jsonToCsv,
  minifyJson,
  parseCsvRows,
  validateJson,
} from '../utils/dataTools';
import {useCopy} from '../hooks/useCopy';

interface DataToolProps {
  onNotify: (msg: string) => void;
  initialSubTab?: 'structured' | 'tokens';
}

const SAMPLE_JSON = `[
  {
    "id": 101,
    "tool": "Картинки",
    "format": "WebP",
    "savingsPct": 68,
    "localOnly": true
  },
  {
    "id": 102,
    "tool": "PDF",
    "format": "PDF 1.7",
    "savingsPct": 0,
    "localOnly": true
  },
  {
    "id": 103,
    "tool": "Данные",
    "format": "JSON/CSV",
    "savingsPct": 41,
    "localOnly": true
  }
]`;

const SAMPLE_JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyXzQwMiIsIm5hbWUiOiLQkNC70LXQutGB0LXQuSDQnNC-0YDQvtC30L7QsiIsInJvbGUiOiJlbmdpbmVlciIsImlhdCI6MTczNTY4OTYwMCwiZXhwIjoxODkzNDU2MDAwfQ.local_signature_demo_only';

function JsonTreeNode({
  name,
  value,
  depth = 0,
  defaultCollapsed = false,
  collapseVersion,
}: {
  name?: string;
  value: unknown;
  depth?: number;
  defaultCollapsed?: boolean;
  collapseVersion: number;
}) {
  const isArray = Array.isArray(value);
  const isObject = value !== null && typeof value === 'object';
  const [collapsed, setCollapsed] = useState(defaultCollapsed);

  useEffect(() => {
    setCollapsed(defaultCollapsed);
  }, [collapseVersion, defaultCollapsed]);

  if (!isObject) {
    let valClass = 'text-[#18181B] dark:text-[#F4F4F5]';
    let rendered = String(value);
    if (typeof value === 'string') {
      valClass = 'text-[#10B981]';
      rendered = `"${value}"`;
    } else if (typeof value === 'number') {
      valClass = 'text-[#EA580C]';
    } else if (typeof value === 'boolean') {
      valClass = 'text-sky-600 dark:text-sky-400';
    } else if (value === null) {
      valClass = 'text-[#71717A]';
      rendered = 'null';
    }

    return (
      <div style={{paddingLeft: `${depth * 14}px`}} className="font-mono text-xs leading-6 flex">
        {name !== undefined && (
          <span className="text-[#52525B] dark:text-[#A1A1AA] mr-1.5 shrink-0">"{name}":</span>
        )}
        <span className={`${valClass} break-all`}>{rendered}</span>
      </div>
    );
  }

  const entries = isArray
    ? (value as unknown[]).map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);
  const openBracket = isArray ? '[' : '{';
  const closeBracket = isArray ? ']' : '}';

  return (
    <div className="font-mono text-xs leading-6">
      <div style={{paddingLeft: `${depth * 14}px`}} className="flex items-center">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? `Развернуть ${name ?? 'блок'}` : `Свернуть ${name ?? 'блок'}`}
          className="inline-flex items-center gap-1 hover:text-[#EA580C] text-[#71717A] mr-1"
        >
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.5} />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.5} />
          )}
        </button>
        {name !== undefined && (
          <span className="text-[#52525B] dark:text-[#A1A1AA] mr-1.5">"{name}":</span>
        )}
        <span className="text-[#71717A]">{openBracket}</span>
        {collapsed && (
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="mx-1.5 text-[11px] text-[#71717A] hover:text-[#EA580C]"
          >
            {isArray ? `${entries.length} элем.` : `${entries.length} ключей`}
          </button>
        )}
        {collapsed && <span className="text-[#71717A]">{closeBracket}</span>}
      </div>

      {!collapsed && (
        <div>
          {entries.map(([k, v]) => (
            <JsonTreeNode
              key={k}
              name={isArray ? undefined : k}
              value={v}
              depth={depth + 1}
              defaultCollapsed={defaultCollapsed}
              collapseVersion={collapseVersion}
            />
          ))}
          <div style={{paddingLeft: `${depth * 14 + 18}px`}} className="text-[#71717A]">
            {closeBracket}
          </div>
        </div>
      )}
    </div>
  );
}

export function DataTool({onNotify, initialSubTab = 'structured'}: DataToolProps) {
  const [subTab, setSubTab] = useState<'structured' | 'tokens'>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // JSON / CSV state
  const [inputText, setInputText] = useState<string>(SAMPLE_JSON);
  const [rightMode, setRightMode] = useState<'tree' | 'table' | 'raw'>('tree');
  const [convertedOutput, setConvertedOutput] = useState<string>('');
  const [convertedKind, setConvertedKind] = useState<'json' | 'csv'>('csv');
  const [collapseAllState, setCollapseAllState] = useState<{collapsed: boolean; version: number}>({
    collapsed: false,
    version: 0,
  });

  // Base64 / URL / JWT state
  const [tokenTab, setTokenTab] = useState<'base64' | 'url' | 'jwt'>('jwt');
  const [b64Plain, setB64Plain] = useState('Верстак — локальная обработка без сети');
  const [b64Encoded, setB64Encoded] = useState(() =>
    encodeBase64Utf8('Верстак — локальная обработка без сети'),
  );
  const [b64Error, setB64Error] = useState<string | null>(null);

  const [urlInput, setUrlInput] = useState(
    'https://verstak.local/tools?tab=data&query=%D0%BF%D1%80%D0%BE%D0%B2%D0%B5%D1%80%D0%BA%D0%B0&limit=25',
  );
  const [jwtInput, setJwtInput] = useState(SAMPLE_JWT);

  const copy = useCopy(onNotify);

  const jsonCheck = useMemo(() => validateJson(inputText), [inputText]);

  const inputLines = useMemo(() => inputText.split('\n'), [inputText]);

  // Build table preview from either valid JSON or CSV
  const tableData = useMemo(() => {
    if (jsonCheck.valid) {
      const asCsv = jsonToCsv(inputText);
      if (!asCsv.error && asCsv.headers.length > 0) {
        return {headers: asCsv.headers, rows: asCsv.rows, source: 'JSON'};
      }
    }
    const rows = parseCsvRows(inputText);
    if (rows.length >= 2) {
      return {headers: rows[0], rows: rows.slice(1), source: 'CSV'};
    }
    return null;
  }, [inputText, jsonCheck.valid]);

  const urlParsed = useMemo(() => decodeUrlSafe(urlInput), [urlInput]);
  const jwtParsed = useMemo(() => decodeJwtToken(jwtInput), [jwtInput]);

  const handleFormatJson = () => {
    const res = formatJson(inputText, 2);
    if (res.error) {
      onNotify(res.error);
      return;
    }
    setInputText(res.output);
    onNotify('JSON отформатирован');
  };

  const handleMinifyJson = () => {
    const res = minifyJson(inputText);
    if (res.error) {
      onNotify(res.error);
      return;
    }
    setInputText(res.output);
    onNotify('JSON сжат в одну строку');
  };

  const handleJsonToCsv = () => {
    const res = jsonToCsv(inputText);
    if (res.error) {
      onNotify(res.error);
      return;
    }
    setConvertedOutput(res.csv);
    setConvertedKind('csv');
    setRightMode('raw');
    onNotify(`Готово: CSV (${res.rows.length} строк)`);
  };

  const handleCsvToJson = () => {
    const res = csvToJson(inputText);
    if (res.error) {
      onNotify(res.error);
      return;
    }
    setConvertedOutput(res.json);
    setConvertedKind('json');
    setRightMode('raw');
    onNotify(`Готово: JSON (${res.rows.length} объектов)`);
  };

  const handleDownloadOutput = () => {
    const content = rightMode === 'raw' && convertedOutput ? convertedOutput : inputText;
    const ext = rightMode === 'raw' && convertedOutput ? convertedKind : 'json';
    const blob = new Blob([content], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `verstak-data.${ext}`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-4">
      {/* Top Sub-Tab Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Раздел данных"
          className="inline-flex p-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'structured'}
            onClick={() => setSubTab('structured')}
            className={`px-3 py-1.5 text-xs font-medium rounded-[4px] transition-colors whitespace-nowrap ${
              subTab === 'structured'
                ? 'bg-[#EA580C] text-white'
                : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
            }`}
          >
            JSON / CSV
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'tokens'}
            onClick={() => setSubTab('tokens')}
            className={`px-3 py-1.5 text-xs font-medium rounded-[4px] transition-colors whitespace-nowrap ${
              subTab === 'tokens'
                ? 'bg-[#EA580C] text-white'
                : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
            }`}
          >
            Base64 · URL · JWT
          </button>
        </div>

        {subTab === 'structured' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleFormatJson}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors"
            >
              <AlignLeft className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
              Форматировать
            </button>
            <button
              type="button"
              onClick={handleMinifyJson}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors"
            >
              <Minimize2 className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
              В одну строку
            </button>
            <button
              type="button"
              onClick={handleJsonToCsv}
              className="px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-xs font-mono font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors"
            >
              JSON → CSV
            </button>
            <button
              type="button"
              onClick={handleCsvToJson}
              className="px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-xs font-mono font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors"
            >
              CSV → JSON
            </button>
            <button
              type="button"
              onClick={() => setInputText(SAMPLE_JSON)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] transition-colors"
            >
              <FileInput className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
              Пример
            </button>
          </div>
        )}
      </div>

      {subTab === 'structured' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
          {/* Left Pane: Numbered Code Editor with Error Line Highlight */}
          <section
            aria-label="Редактор JSON или CSV"
            className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] flex flex-col overflow-hidden"
          >
            <div className="px-3.5 py-2 border-b border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-between text-xs">
              <span className="font-medium text-[#18181B] dark:text-[#F4F4F5]">
                Входные данные (JSON / CSV)
              </span>
              <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                {jsonCheck.valid ? (
                  <span className="inline-flex items-center gap-1 text-[#10B981]">
                    <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    JSON валиден
                  </span>
                ) : tableData?.source === 'CSV' ? (
                  <span className="text-[#EA580C]">Обнаружен CSV ({tableData.rows.length} стр.)</span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-red-500">
                    <AlertCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                    {jsonCheck.errorLine ? `Строка ${jsonCheck.errorLine}` : 'Ошибка'}
                  </span>
                )}
              </div>
            </div>

            <div className="relative flex-1 flex min-h-[360px] max-h-[480px] overflow-auto">
              {/* Line Numbers Gutter */}
              <div
                aria-hidden="true"
                className="py-3 px-2 border-r border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] font-mono text-xs leading-6 text-right select-none tabular-nums shrink-0 min-w-[42px]"
              >
                {inputLines.map((_, i) => {
                  const lineNum = i + 1;
                  const isErr =
                    !jsonCheck.valid &&
                    tableData?.source !== 'CSV' &&
                    jsonCheck.errorLine === lineNum;
                  return (
                    <div
                      key={lineNum}
                      className={
                        isErr
                          ? 'bg-red-500/20 text-red-500 font-semibold -mx-2 px-2'
                          : 'text-[#71717A]'
                      }
                    >
                      {lineNum}
                    </div>
                  );
                })}
              </div>

              <textarea
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                spellCheck={false}
                aria-label="Редактор JSON и CSV"
                rows={Math.max(15, inputLines.length)}
                className="flex-1 min-w-0 py-3 px-3 bg-transparent font-mono text-xs leading-6 text-[#18181B] dark:text-[#F4F4F5] focus:outline-none resize-none whitespace-pre overflow-x-auto overflow-y-hidden"
              />
            </div>

            {inputText.trim().length > 0 &&
              !jsonCheck.valid &&
              tableData?.source !== 'CSV' &&
              jsonCheck.errorMessage && (
                <div
                  role="alert"
                  className="px-3.5 py-2 border-t border-red-500/30 bg-red-500/10 text-xs font-mono text-red-600 dark:text-red-400"
                >
                  {jsonCheck.errorMessage}
                </div>
              )}
          </section>

          {/* Right Pane: Collapsible JSON Tree / Table Preview / Raw Converted Output */}
          <section
            aria-label="Просмотр и результат"
            className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] flex flex-col overflow-hidden"
          >
            <div className="px-3.5 py-2 border-b border-[#E4E4E7] dark:border-[#27272A] flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex p-0.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113]">
                <button
                  type="button"
                  onClick={() => setRightMode('tree')}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-[4px] transition-colors ${
                    rightMode === 'tree'
                      ? 'bg-[#EA580C] text-white'
                      : 'text-[#52525B] dark:text-[#A1A1AA]'
                  }`}
                >
                  <FileCode2 className="w-3 h-3" strokeWidth={1.5} />
                  Дерево JSON
                </button>
                <button
                  type="button"
                  onClick={() => setRightMode('table')}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-[4px] transition-colors ${
                    rightMode === 'table'
                      ? 'bg-[#EA580C] text-white'
                      : 'text-[#52525B] dark:text-[#A1A1AA]'
                  }`}
                >
                  <Table className="w-3 h-3" strokeWidth={1.5} />
                  Таблица
                </button>
                <button
                  type="button"
                  onClick={() => setRightMode('raw')}
                  className={`px-2 py-1 text-[11px] font-medium rounded-[4px] transition-colors ${
                    rightMode === 'raw'
                      ? 'bg-[#EA580C] text-white'
                      : 'text-[#52525B] dark:text-[#A1A1AA]'
                  }`}
                >
                  Результат ({convertedKind.toUpperCase()})
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {rightMode === 'tree' && jsonCheck.valid && (
                  <button
                    type="button"
                    onClick={() =>
                      setCollapseAllState((s) => ({
                        collapsed: !s.collapsed,
                        version: s.version + 1,
                      }))
                    }
                    className="px-2 py-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-[11px] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]"
                  >
                    {collapseAllState.collapsed ? 'Развернуть всё' : 'Свернуть всё'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    void copy(
                      rightMode === 'raw' && convertedOutput ? convertedOutput : inputText,
                    )
                  }
                  aria-label="Скопировать вывод"
                  className="p-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-[#52525B] dark:text-[#A1A1AA] hover:border-[#EA580C] hover:text-[#EA580C]"
                >
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
                <button
                  type="button"
                  onClick={handleDownloadOutput}
                  aria-label="Скачать файл данных"
                  className="p-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-[#52525B] dark:text-[#A1A1AA] hover:border-[#EA580C] hover:text-[#EA580C]"
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-[360px] max-h-[480px] overflow-auto p-3.5">
              {rightMode === 'tree' &&
                (jsonCheck.valid ? (
                  <JsonTreeNode
                    value={jsonCheck.value}
                    defaultCollapsed={collapseAllState.collapsed}
                    collapseVersion={collapseAllState.version}
                  />
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-[#71717A] dark:text-[#A1A1AA] text-center px-4">
                    Исправьте синтаксис JSON слева или нажмите «CSV → JSON», чтобы увидеть структуру.
                  </div>
                ))}

              {rightMode === 'table' &&
                (tableData ? (
                  <div className="overflow-auto -m-3.5">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 bg-[#F5F4F0] dark:bg-[#111113] border-b border-[#E4E4E7] dark:border-[#27272A]">
                        <tr>
                          <th className="px-3 py-2 font-mono text-[11px] text-[#71717A] w-10">#</th>
                          {tableData.headers.map((h, i) => (
                            <th
                              key={i}
                              className="px-3 py-2 font-mono text-[11px] font-semibold text-[#18181B] dark:text-[#F4F4F5] whitespace-nowrap"
                            >
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#27272A] font-mono tabular-nums">
                        {tableData.rows.map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className="hover:bg-[#F5F4F0]/70 dark:hover:bg-[#111113]/70"
                          >
                            <td className="px-3 py-2 text-[#71717A]">{rIdx + 1}</td>
                            {tableData.headers.map((_, cIdx) => (
                              <td
                                key={cIdx}
                                className="px-3 py-2 text-[#18181B] dark:text-[#F4F4F5] whitespace-nowrap"
                              >
                                {row[cIdx] ?? ''}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-[#71717A] dark:text-[#A1A1AA] text-center px-4">
                    Для таблицы нужен массив объектов JSON или корректный CSV с заголовками.
                  </div>
                ))}

              {rightMode === 'raw' && (
                <pre className="font-mono text-xs leading-6 text-[#18181B] dark:text-[#F4F4F5] whitespace-pre-wrap break-all">
                  {convertedOutput ||
                    'Нажмите «JSON → CSV» или «CSV → JSON» сверху, чтобы получить результат конвертации.'}
                </pre>
              )}
            </div>
          </section>
        </div>
      ) : (
        /* Base64 · URL · JWT */
        <div className="space-y-4">
          <div className="inline-flex p-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B]">
            {(
              [
                {id: 'jwt', label: 'Декодер JWT'},
                {id: 'base64', label: 'Base64 (UTF-8)'},
                {id: 'url', label: 'URL-строки'},
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTokenTab(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-[4px] transition-colors ${
                  tokenTab === t.id
                    ? 'bg-[#EA580C] text-white'
                    : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tokenTab === 'base64' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden">
                <div className="px-3.5 py-2 border-b border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-between text-xs">
                  <label htmlFor="b64-plain" className="font-medium text-[#18181B] dark:text-[#F4F4F5]">
                    Обычный текст
                  </label>
                  <button
                    type="button"
                    onClick={() => void copy(b64Plain)}
                    className="text-[#71717A] hover:text-[#EA580C]"
                  >
                    Копировать
                  </button>
                </div>
                <textarea
                  id="b64-plain"
                  rows={8}
                  value={b64Plain}
                  onChange={(e) => {
                    const val = e.target.value;
                    setB64Plain(val);
                    setB64Encoded(encodeBase64Utf8(val));
                    setB64Error(null);
                  }}
                  className="w-full p-3.5 bg-transparent font-mono text-xs leading-relaxed text-[#18181B] dark:text-[#F4F4F5] focus:outline-none"
                />
              </div>

              <div className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden">
                <div className="px-3.5 py-2 border-b border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-between text-xs">
                  <label htmlFor="b64-enc" className="font-medium text-[#18181B] dark:text-[#F4F4F5]">
                    Base64
                  </label>
                  <button
                    type="button"
                    onClick={() => void copy(b64Encoded)}
                    className="text-[#71717A] hover:text-[#EA580C]"
                  >
                    Копировать
                  </button>
                </div>
                <textarea
                  id="b64-enc"
                  rows={8}
                  value={b64Encoded}
                  onChange={(e) => {
                    const val = e.target.value;
                    setB64Encoded(val);
                    const dec = decodeBase64Utf8(val);
                    if (dec.error) {
                      setB64Error(dec.error);
                    } else {
                      setB64Plain(dec.output);
                      setB64Error(null);
                    }
                  }}
                  className="w-full p-3.5 bg-transparent font-mono text-xs leading-relaxed text-[#18181B] dark:text-[#F4F4F5] focus:outline-none break-all"
                />
                {b64Error && (
                  <div className="px-3.5 py-2 border-t border-red-500/30 bg-red-500/10 text-xs font-mono text-red-500">
                    {b64Error}
                  </div>
                )}
              </div>
            </div>
          )}

          {tokenTab === 'url' && (
            <div className="space-y-4">
              <div className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden">
                <div className="px-3.5 py-2 border-b border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-between text-xs">
                  <label htmlFor="url-input" className="font-medium text-[#18181B] dark:text-[#F4F4F5]">
                    Исходная URL-строка
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setUrlInput(encodeURIComponent(urlInput))}
                      className="text-[#EA580C] hover:underline"
                    >
                      Кодировать
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!urlParsed.error) setUrlInput(urlParsed.decoded);
                      }}
                      className="text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]"
                    >
                      Декодировать
                    </button>
                  </div>
                </div>
                <textarea
                  id="url-input"
                  rows={3}
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  className="w-full p-3.5 bg-transparent font-mono text-xs leading-relaxed text-[#18181B] dark:text-[#F4F4F5] focus:outline-none break-all"
                />
              </div>

              <div className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                    Расшифрованный вид
                  </span>
                  {!urlParsed.error && (
                    <button
                      type="button"
                      onClick={() => void copy(urlParsed.decoded)}
                      className="text-xs text-[#EA580C] hover:underline"
                    >
                      Копировать
                    </button>
                  )}
                </div>
                {urlParsed.error ? (
                  <p className="text-xs font-mono text-red-500">{urlParsed.error}</p>
                ) : (
                  <p className="font-mono text-xs text-[#18181B] dark:text-[#F4F4F5] break-all p-2.5 rounded-[6px] bg-[#F5F4F0] dark:bg-[#111113] border border-[#E4E4E7] dark:border-[#27272A]">
                    {urlParsed.decoded}
                  </p>
                )}

                {urlParsed.params.length > 0 && (
                  <div className="pt-2">
                    <span className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-2">
                      Параметры запроса ({urlParsed.params.length})
                    </span>
                    <div className="rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] overflow-hidden">
                      <table className="w-full text-left font-mono text-xs">
                        <thead className="bg-[#F5F4F0] dark:bg-[#111113] border-b border-[#E4E4E7] dark:border-[#27272A]">
                          <tr>
                            <th className="px-3 py-1.5 text-[#71717A] font-medium">Ключ</th>
                            <th className="px-3 py-1.5 text-[#71717A] font-medium">Значение</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#27272A]">
                          {urlParsed.params.map((p, idx) => (
                            <tr key={`${p.key}-${idx}`}>
                              <td className="px-3 py-1.5 text-[#EA580C]">{p.key}</td>
                              <td className="px-3 py-1.5 text-[#18181B] dark:text-[#F4F4F5] break-all">
                                {p.value}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {tokenTab === 'jwt' && (
            <div className="space-y-4">
              <div className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden">
                <div className="px-3.5 py-2 border-b border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-between text-xs">
                  <label htmlFor="jwt-input" className="font-medium text-[#18181B] dark:text-[#F4F4F5]">
                    JWT-токен (разбирается локально)
                  </label>
                  <button
                    type="button"
                    onClick={() => setJwtInput(SAMPLE_JWT)}
                    className="text-[#EA580C] hover:underline"
                  >
                    Вставить пример
                  </button>
                </div>
                <textarea
                  id="jwt-input"
                  rows={3}
                  value={jwtInput}
                  onChange={(e) => setJwtInput(e.target.value)}
                  placeholder="eyJhbGciOi..."
                  className="w-full p-3.5 bg-transparent font-mono text-xs leading-relaxed text-[#18181B] dark:text-[#F4F4F5] focus:outline-none break-all"
                />
                {jwtParsed.error && (
                  <div className="px-3.5 py-2 border-t border-red-500/30 bg-red-500/10 text-xs font-mono text-red-500">
                    {jwtParsed.error}
                  </div>
                )}
              </div>

              {jwtParsed.decoded && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden">
                    <div className="px-3.5 py-2 border-b border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-between text-xs">
                      <span className="font-mono font-medium text-[#EA580C]">HEADER</span>
                      <button
                        type="button"
                        onClick={() => void copy(JSON.stringify(jwtParsed.decoded?.header, null, 2))}
                        className="text-[#71717A] hover:text-[#EA580C]"
                      >
                        Копировать
                      </button>
                    </div>
                    <pre className="p-3.5 font-mono text-xs leading-6 text-[#18181B] dark:text-[#F4F4F5] overflow-x-auto">
                      {JSON.stringify(jwtParsed.decoded.header, null, 2)}
                    </pre>
                  </div>

                  <div className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden">
                    <div className="px-3.5 py-2 border-b border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-between text-xs">
                      <span className="font-mono font-medium text-[#10B981]">PAYLOAD</span>
                      <button
                        type="button"
                        onClick={() => void copy(JSON.stringify(jwtParsed.decoded?.payload, null, 2))}
                        className="text-[#71717A] hover:text-[#EA580C]"
                      >
                        Копировать
                      </button>
                    </div>
                    <pre className="p-3.5 font-mono text-xs leading-6 text-[#18181B] dark:text-[#F4F4F5] overflow-x-auto">
                      {JSON.stringify(jwtParsed.decoded.payload, null, 2)}
                    </pre>
                    {(jwtParsed.decoded.issuedAt || jwtParsed.decoded.expiresAt) && (
                      <div className="px-3.5 py-2.5 border-t border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
                        {jwtParsed.decoded.issuedAt && <span>Выдан: {jwtParsed.decoded.issuedAt}</span>}
                        {jwtParsed.decoded.expiresAt && (
                          <span>Истекает: {jwtParsed.decoded.expiresAt}</span>
                        )}
                        {jwtParsed.decoded.isExpired !== null && (
                          <span
                            className={
                              jwtParsed.decoded.isExpired
                                ? 'text-red-500 font-medium'
                                : 'text-[#10B981] font-medium'
                            }
                          >
                            {jwtParsed.decoded.isExpired ? 'Срок истёк' : 'Срок действителен'}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
