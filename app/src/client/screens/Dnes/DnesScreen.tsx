/** ZÁSTUPNÁ STRÁNKA: nahrazuje ji agent, který staví obrazovku „Dnes" (fáze 2). */
import { EmptyState, PageHeader } from '../../ui';

export default function DnesScreen() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Dnes" description="Denní souhrn rozhovorů se připravuje." />
      <EmptyState title="Souhrn zatím není hotový" text="Až budou medvídci posílat rozhovory, objeví se tady shrnutí pro každé dítě." />
    </div>
  );
}
