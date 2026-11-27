/** VLASTNÍK: design lane (Claude-2). Dočasná kostra ze scaffoldu: jen ověří, že data tečou. */
import { useLive } from './hooks/useLive';

export default function App() {
  const { snapshot, spojeni } = useLive();
  return (
    <main className="p-6">
      <h1 className="text-2xl font-semibold">HUGO Centrum</h1>
      <p className="text-text-muted">Spojení: {spojeni}</p>
      <ul className="mt-4 space-y-1">
        {snapshot?.zarizeni.map((d) => <li key={d.id}>{d.id} – {d.nazev} ({d.stav})</li>)}
      </ul>
    </main>
  );
}
