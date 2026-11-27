/** ZÁSTUPNÁ STRÁNKA: seznam upozornění (task #8, design lane). */
import { EmptyState, PageHeader } from '../ui';

export default function Upozorneni() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Upozornění" description="Důležité okamžiky z rozhovorů s dětmi." />
      <EmptyState title="Žádná upozornění" text="Když medvídek zaznamená něco, co má personál vědět, objeví se to tady." />
    </div>
  );
}
