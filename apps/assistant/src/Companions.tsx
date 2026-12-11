import { Character } from "./Character";
import { t, tx } from "./i18n";
import { companions } from "./model";

export function CompanionsPage({ onOpen }: { onOpen: (id: string) => void }) {
  return (
    <div className="page">
      <div className="page-head">
        <h1>{t("얼굴 보며 대화하기", "Talk face to face")}</h1>
        <p className="muted">{t("성격마다 말투와 관심사가 달라요. 골라서 말로 대화해 보세요.", "Each one has its own voice and focus. Pick one and just talk.")}</p>
      </div>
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
