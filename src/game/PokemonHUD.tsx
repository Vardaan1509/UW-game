import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, ShieldAlert, X } from "lucide-react";
import type { Pokemon } from "./pokemon";
import PokemonSprite from "./PokemonSprite";
import styles from "./game.module.css";

interface PokemonHUDProps {
  team: Pokemon[];
  repelUntil: number | null;
  repels: number;
  onUseRepel: () => void;
  onOpenTrade: () => void;
}

const PokemonHUD = ({ team, repelUntil, repels, onUseRepel, onOpenTrade }: PokemonHUDProps) => {
  const [open, setOpen] = useState(true);
  const [now, setNow] = useState(Date.now());
  const repelActive = repelUntil !== null && now < repelUntil;

  // Tick the countdown only while a repel is running.
  useEffect(() => {
    if (repelUntil === null) return;
    setNow(Date.now());
    const t = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= repelUntil) window.clearInterval(t);
    }, 500);
    return () => window.clearInterval(t);
  }, [repelUntil]);

  const canTrade = team.length > 1;

  return (
    <>
      {repelActive && (
        <div className={styles.repelBadge}>
          <ShieldAlert className={styles.repelIcon} />
          <span className={styles.repelTime}>Repel: {Math.ceil((repelUntil! - now) / 1000)}s</span>
        </div>
      )}

      <div className={styles.teamPanel} style={{ top: repelActive ? 60 : 16 }}>
        {team.length === 0 ? (
          <div className={styles.teamEmpty}>
            <p className={styles.teamEmptyTitle}>No Pokemon yet</p>
            <p className={styles.teamEmptyHint}>Talk to Vardaan outside E7</p>
          </div>
        ) : (
          <>
            <button onClick={() => setOpen(!open)} className={styles.teamToggle}>
              <span className={styles.teamTitle}>Team ({team.length})</span>
              {open ? <ChevronUp className={styles.chevron} /> : <ChevronDown className={styles.chevron} />}
            </button>
            {open && (
              <div className={styles.teamList}>
                {team.map((p) => (
                  <PokemonRow key={p.uid} pokemon={p} />
                ))}
                <button
                  onClick={onOpenTrade}
                  disabled={!canTrade}
                  className={`${styles.smallButton} ${styles.tradeButton}`}
                >
                  {canTrade ? "Trade for Repel Spray" : "Need 2+ Pokemon to trade"}
                </button>
              </div>
            )}
          </>
        )}
        {repels > 0 && (
          <div className={styles.repelRow}>
            <span className={styles.repelCount}>
              Repel Spray <span className={styles.repelCountNumber}>x{repels}</span>
            </span>
            <button onClick={onUseRepel} className={`${styles.smallButton} ${styles.useButton}`}>
              Use
            </button>
          </div>
        )}
      </div>
    </>
  );
};

const PokemonRow = ({ pokemon }: { pokemon: Pokemon }) => (
  <div className={`${styles.teamRow} ${pokemon.species.isLegendary ? styles.teamRowLegendary : ""}`}>
    <PokemonSprite species={pokemon.species} size={40} />
    <div className={styles.info}>
      <div className={styles.cardName}>
        {pokemon.species.isLegendary && "★ "}
        {pokemon.species.name}
      </div>
      <div className={styles.rowMeta}>
        <span className={styles.level}>Lv {pokemon.level}</span>
        <span className={styles.rowType}>{pokemon.species.type}</span>
      </div>
    </div>
  </div>
);

interface TradeModalProps {
  team: Pokemon[];
  onCancel: () => void;
  onConfirm: (p: Pokemon) => void;
}

export const TradeModal = ({ team, onCancel, onConfirm }: TradeModalProps) => (
  <div className={styles.modalOverlay}>
    <div className={`${styles.modal} ${styles.tradeModal}`}>
      <div className={styles.tradeHeader}>
        <div>
          <p className={`${styles.eyebrow} ${styles.eyebrowGreen}`}>Repel Shop</p>
          <h2 className={styles.modalTitle}>Trade a Pokemon</h2>
        </div>
        <button onClick={onCancel} className={styles.closeButton} aria-label="Close">
          <X className={styles.closeIcon} />
        </button>
      </div>
      <p className={styles.tradeText}>
        Trade one Pokemon for a Repel Spray, used straight away. Wild Pokemon stay away for 30
        seconds. You can't trade a legendary.
      </p>
      <div className={styles.tradeGrid}>
        {team.map((p) => {
          const legendary = !!p.species.isLegendary;
          return (
            <button key={p.uid} onClick={() => onConfirm(p)} disabled={legendary} className={styles.tradeCard}>
              <PokemonSprite species={p.species} size={48} />
              <div className={styles.cardName}>
                {legendary && "★ "}
                {p.species.name}
              </div>
              <div className={styles.level}>Lv {p.level}</div>
            </button>
          );
        })}
      </div>
    </div>
  </div>
);

export default PokemonHUD;
