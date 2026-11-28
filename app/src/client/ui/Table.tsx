import type { KeyboardEvent, ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { cn } from './cn';

export type SortDir = 'asc' | 'desc';
export interface SortState {
  id: string;
  dir: SortDir;
}

export interface Column<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** funkce pro řazení; bez ní sloupec neřadí */
  sort?: (a: T, b: T) => number;
  align?: 'left' | 'right';
  /** skryje sloupec pod danou šířkou obrazovky (aby se tabulka vešla na tablet) */
  hideBelow?: 'md' | 'lg' | 'xl' | '2xl';
  /** třídy pro šířku, např. w-48 */
  className?: string;
}

const HIDE = { md: 'max-md:hidden', lg: 'max-lg:hidden', xl: 'max-xl:hidden', '2xl': 'max-2xl:hidden' } as const;

/** Seřadí řádky podle zvoleného sloupce; bez řazení vrátí původní pořadí. */
export function seraditRadky<T>(rows: T[], columns: Column<T>[], sort: SortState | null): T[] {
  if (!sort) return rows;
  const col = columns.find((c) => c.id === sort.id);
  const porovnat = col?.sort;
  if (!porovnat) return rows;
  const dir = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => dir * porovnat(a, b));
}

export interface TableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  /** popis tabulky pro čtečku obrazovky */
  caption: string;
  sort?: SortState | null;
  onSortChange?: (s: SortState | null) => void;
  /** klik nebo Enter na řádku */
  onRowClick?: (row: T) => void;
  /** řádek se zvýrazní jako vybraný (např. otevřený v postranním panelu) */
  selectedKey?: string | null;
  /** zobrazí se místo tabulky, když nejsou žádné řádky */
  empty?: ReactNode;
  className?: string;
}

/**
 * Tabulka s řazením, lepivou hlavičkou a ovládáním klávesnicí (šipky nahoru a dolů mezi řádky, Enter otevře).
 * Řazení je řízené zvenku (`sort`, `onSortChange`); `rows` je potřeba předat už seřazené (seraditRadky).
 */
export function Table<T>({ columns, rows, rowKey, caption, sort, onSortChange, onRowClick, selectedKey, empty, className }: TableProps<T>) {
  function prepnoutRazeni(col: Column<T>) {
    if (!col.sort || !onSortChange) return;
    if (sort?.id !== col.id) onSortChange({ id: col.id, dir: 'asc' });
    else if (sort.dir === 'asc') onSortChange({ id: col.id, dir: 'desc' });
    else onSortChange(null);
  }

  function onRowKey(e: KeyboardEvent<HTMLTableRowElement>, row: T) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onRowClick?.(row);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const sousedni = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling;
      (sousedni as HTMLElement | null)?.focus();
    }
  }

  if (rows.length === 0 && empty) return <>{empty}</>;

  return (
    <div className={cn('max-h-[calc(100dvh-14rem)] overflow-auto rounded-lg border border-border bg-surface-1', className)}>
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">{caption}</caption>
        <thead className="sticky top-0 z-10 bg-surface-2">
          <tr className="border-b border-border">
            {columns.map((c) => {
              const aktivni = sort?.id === c.id;
              const ariaSort = aktivni ? (sort?.dir === 'asc' ? 'ascending' : 'descending') : c.sort ? 'none' : undefined;
              return (
                <th
                  key={c.id}
                  scope="col"
                  aria-sort={ariaSort}
                  className={cn('px-3 py-2 font-medium text-text-muted', c.align === 'right' && 'text-right', c.hideBelow && HIDE[c.hideBelow], c.className)}
                >
                  {c.sort ? (
                    <button
                      type="button"
                      onClick={() => prepnoutRazeni(c)}
                      className={cn('-mx-1 inline-flex min-h-9 items-center gap-1 rounded px-1 font-medium hover:text-text coarse:min-h-11', aktivni && 'text-text')}
                    >
                      {c.header}
                      {aktivni ? (
                        sort?.dir === 'asc' ? <ArrowUp className="h-3.5 w-3.5" aria-hidden /> : <ArrowDown className="h-3.5 w-3.5" aria-hidden />
                      ) : (
                        <ChevronsUpDown className="h-3.5 w-3.5 opacity-50" aria-hidden />
                      )}
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const k = rowKey(row);
            const vybrany = selectedKey === k;
            return (
              <tr
                key={k}
                tabIndex={onRowClick ? 0 : undefined}
                aria-selected={onRowClick ? vybrany : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                onKeyDown={onRowClick ? (e) => onRowKey(e, row) : undefined}
                className={cn(
                  'border-b border-border last:border-b-0',
                  onRowClick && 'cursor-pointer transition-colors duration-150 hover:bg-surface-2',
                  vybrany && 'bg-accent-soft hover:bg-accent-soft',
                )}
              >
                {columns.map((c) => (
                  <td key={c.id} className={cn('px-3 py-2.5 align-middle coarse:py-3', c.align === 'right' && 'text-right', c.hideBelow && HIDE[c.hideBelow], c.className)}>
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
