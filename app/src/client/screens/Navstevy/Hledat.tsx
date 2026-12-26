import { useRef } from 'react';
import { Search } from 'lucide-react';
import { TextInput, useShortcuts } from '../../ui';

export function Hledat({ hodnota, zmenit, popis }: { hodnota: string; zmenit: (text: string) => void; popis: string }) {
  const pole = useRef<HTMLInputElement>(null);
  useShortcuts({
    '/': (e) => {
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], dialog[open]')) return;
      e.preventDefault();
      pole.current?.select();
      pole.current?.focus();
    },
  });
  return (
    <div role="search" className="w-full min-w-0 sm:w-80">
      <TextInput
        ref={pole}
        type="search"
        icon={<Search className="h-4 w-4" />}
        aria-label={`Hledat na oddělení – ${popis.toLowerCase()}`}
        placeholder="Hledat na oddělení"
        aria-keyshortcuts="/"
        autoComplete="off"
        spellCheck={false}
        value={hodnota}
        onChange={(e) => zmenit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && hodnota) {
            e.preventDefault();
            zmenit('');
          }
        }}
        suffix={!hodnota ? <kbd className="hidden rounded border border-border px-1.5 py-0.5 font-sans text-xs md:inline coarse:hidden">/</kbd> : undefined}
      />
    </div>
  );
}
