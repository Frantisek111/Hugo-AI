/** ZÁSTUPNÁ STRÁNKA: nahrazuje ji Frantisek111-Codex-2 (task #3) plným detailem zařízení. */
import { Link, useParams } from 'react-router-dom';
import { useDevice } from '../hooks/useLive';
import { EmptyState, PageHeader } from '../ui';

export default function DeviceDetail() {
  const { id } = useParams();
  const d = useDevice(id);
  if (!d) {
    return <EmptyState title="Medvídek nenalezen" text="Takový medvídek v seznamu není. Možná byl smazán." action={<Link className="font-semibold text-accent underline" to="/">Zpět na přehled</Link>} />;
  }
  return <PageHeader title={d.nazev} description="Detail zařízení se připravuje." />;
}
