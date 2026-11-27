import { Link } from 'react-router-dom';
import { EmptyState } from '../ui';

export default function NenalezenaStranka() {
  return (
    <EmptyState
      title="Tuto stránku nemůžeme najít"
      text="Odkaz je možná zastaralý nebo v adrese chybí část."
      action={<Link className="inline-flex min-h-11 items-center rounded px-3 font-semibold text-accent underline" to="/">Zpět na přehled</Link>}
    />
  );
}
