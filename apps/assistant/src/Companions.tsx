import { Character } from "./Character";
import { tx } from "./i18n";
import { companions } from "./model";

export function CompanionsPage({ onOpen }: { onOpen: (id: string) => void }) {
  return (
    <div className="page">
      <div className="comp-grid">
        {companions.map((c) => (
          <button key={c.id} className="comp-card" onClick={() => onOpen(c.id)}>
            <div className="comp-stage" style={{ background: `linear-gradient(180deg, ${c.bg[0]}, ${c.bg[1]})` }}>
              <Character color={c.color} size={124} />
            </div>
            <div className="comp-info">
              <b>{tx(c.name)}</b>
              <span>{tx(c.role)}</span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
