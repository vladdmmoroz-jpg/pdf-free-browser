export type ToolId = 'images' | 'pdf' | 'text' | 'data' | 'crypto';

export type ThemeMode = 'dark' | 'light';

export interface ToolMeta {
  id: ToolId;
  shortcut: string;
  label: string;
  shortLabel: string;
  description: string;
}

export const TOOLS: ToolMeta[] = [
  {
    id: 'images',
    shortcut: '1',
    label: 'Картинки',
    shortLabel: 'Картинки',
    description: 'Сжатие, конвертация форматов и очистка EXIF',
  },
  {
    id: 'pdf',
    shortcut: '2',
    label: 'PDF',
    shortLabel: 'PDF',
    description: 'Создание из фото, сжатие PDF, склейка и разбор страниц',
  },
  {
    id: 'text',
    shortcut: '3',
    label: 'Текст',
    shortLabel: 'Текст',
    description: 'Орфография, пунктуация, редактура и сравнение версий',
  },
  {
    id: 'data',
    shortcut: '4',
    label: 'Данные',
    shortLabel: 'Данные',
    description: 'JSON, CSV-таблицы, Base64, URL и JWT',
  },
  {
    id: 'crypto',
    shortcut: '5',
    label: 'Ключи и хеши',
    shortLabel: 'Ключи',
    description: 'Пароли, UUID / NanoID и контрольные суммы',
  },
];

export interface CommandItem {
  id: string;
  title: string;
  group: string;
  shortcut?: string;
  keywords: string;
  onSelect: () => void;
}
