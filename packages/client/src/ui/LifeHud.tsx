import { useState } from "react";
import { SEASON_LABELS, inventoryItems, type PlayerStats } from "../life.js";

export function LifeHud(props: { stats: PlayerStats; weatherLabel: string; onOpenPeople: () => void }) {
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const items = inventoryItems(props.stats.inventory);
  const energy = Math.max(0, Math.min(100, props.stats.energy));
  const hunger = Math.max(0, Math.min(100, props.stats.hunger));
  return (
    <div className="lifehud">
      <div className="life-row">
        <button className="money" onClick={() => setInventoryOpen((open) => !open)} title="Pockets">
          ${props.stats.money}
        </button>
        <span className="season">{SEASON_LABELS[props.stats.season]}</span>
        <span className="weather-label">{props.weatherLabel}</span>
        {props.stats.business && <span className="business-badge">Business</span>}
        <button className="people-link" onClick={props.onOpenPeople}>People</button>
      </div>
      <div
        className={"meter " + (energy <= 25 ? "low" : "")}
        role="progressbar"
        aria-label="Energy"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(energy)}
      >
        <span>Energy</span>
        <div className="meter-track"><div className="meter-fill energy" style={{ width: energy + "%" }} /></div>
        <span className="meter-value">{Math.round(energy)}</span>
      </div>
      <div
        className={"meter " + (hunger <= 25 ? "low" : "")}
        role="progressbar"
        aria-label="Hunger"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hunger)}
      >
        <span>Hunger</span>
        <div className="meter-track"><div className="meter-fill hunger" style={{ width: hunger + "%" }} /></div>
        <span className="meter-value">{Math.round(hunger)}</span>
      </div>
      {inventoryOpen && (
        <div className="inventory">
          <div className="inventory-head">Pockets</div>
          {items.length === 0 && <p className="empty">Nothing yet.</p>}
          {items.map((item) => (
            <div key={item.id} className="inventory-item">
              <span>{item.name}</span>
              <span className="qty">x{item.qty}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
