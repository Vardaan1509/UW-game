import React, { useEffect, useState } from "react";
import { ChevronIcon, CloseIcon, ShieldIcon } from "./icons";
import type { Codemon } from "./codemon";
import CodemonSprite from "./CodemonSprite";
import styles from "./game.module.css";

interface CodemonHUDProps {
  team: Codemon[];
  repelUntil: number | null;
  repels: number;
  onUseRepel: () => void;
  onOpenTrade: () => void;
}

const CodemonHUD = ({ team, repelUntil, repels, onUseRepel, onOpenTrade }: CodemonHUDProps) => {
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
          <ShieldIcon className={styles.repelIcon} />
          <span className={styles.repelTime}>Repel: {Math.ceil((repelUntil - now) / 1000)}s</span>
        </div>
      )}

      <div className={styles.teamPanel} style={{ top: repelActive ? 60 : 16 }}>
        {team.length === 0 ? (
          <div className={styles.teamEmpty}>
            <div className={styles.teamEmptyTitle}>No Codemons yet</div>
            <div className={styles.teamEmptyHint}>Talk to Vardaan outside E7</div>
          </div>
        ) : (
          <>
            <button onClick={() => setOpen(!open)} className={styles.teamToggle}>
              <span className={styles.teamTitle}>Team ({team.length})</span>
              {open ? <ChevronIcon direction="up" className={styles.chevron} /> : <ChevronIcon direction="down" className={styles.chevron} />}
            </button>
            {open && (
              <div className={styles.teamList}>
                {team.map((p) => (
                  <CodemonRow key={p.uid} codemon={p} />
                ))}
                <button
                  onClick={onOpenTrade}
                  disabled={!canTrade}
                  className={`${styles.smallButton} ${styles.tradeButton}`}
                >
                  {canTrade ? "Trade for Repel Spray" : "Need 2+ Codemons to trade"}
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

const CodemonRow = ({ codemon }: { codemon: Codemon }) => (
  <div className={`${styles.teamRow} ${codemon.species.isLegendary ? styles.teamRowLegendary : ""}`}>
    <CodemonSprite species={codemon.species} size={40} />
    <div className={styles.info}>
      <div className={styles.cardName}>
        {codemon.species.isLegendary && "★ "}
        {codemon.species.name}
      </div>
      <div className={styles.rowMeta}>
        <span className={styles.level}>Lv {codemon.level}</span>
        <span className={styles.rowType}>{codemon.species.type}</span>
      </div>
    </div>
  </div>
);

interface TradeModalProps {
  team: Codemon[];
  onCancel: () => void;
  onConfirm: (p: Codemon) => void;
}

export const TradeModal = ({ team, onCancel, onConfirm }: TradeModalProps) => (
  <div className={styles.modalOverlay}>
    <div className={`${styles.modal} ${styles.tradeModal}`}>
      <div className={styles.tradeHeader}>
        <div>
          <div className={`${styles.eyebrow} ${styles.eyebrowGreen}`}>Repel Shop</div>
          <div className={styles.modalTitle}>Trade a Codemon</div>
        </div>
        <button onClick={onCancel} className={styles.closeButton} aria-label="Close">
          <CloseIcon className={styles.closeIcon} />
        </button>
      </div>
      <div className={styles.tradeText}>
        Trade one Codemon for a Repel Spray, used straight away. Wild Codemons stay away for 30
        seconds. You can&apos;t trade a legendary.
      </div>
      <div className={styles.tradeGrid}>
        {team.map((p) => {
          const legendary = !!p.species.isLegendary;
          return (
            <button key={p.uid} onClick={() => onConfirm(p)} disabled={legendary} className={styles.tradeCard}>
              <CodemonSprite species={p.species} size={48} />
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

export default CodemonHUD;
