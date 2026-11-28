import { useEffect, useRef, useState } from "react";
import { MAX_LEVEL, resolveBattle, rollLevelUps, type Pokemon } from "./pokemon";
import { sounds } from "./sounds";
import PokemonSprite from "./PokemonSprite";
import styles from "./game.module.css";

interface BattleScreenProps {
  team: Pokemon[];
  opponents: Pokemon[]; // one wild Pokemon, or a trainer's team in order
  trainerName?: string; // set for trainer battles: you win, but don't catch anything
  onEnd: (result: "win" | "lose", leveledUpUids: string[]) => void;
}

const MAX_PARTY = 3;
const SPRITE_SIZE = 160;

// Timings of the scripted battle sequence, in ms.
const SEND_OUT_MS = 1000;
const ATTACK_MS = 900;
const EXPLANATION_MS = 1500;
const FAINT_MS = 1200;
const NEXT_UP_MS = 900;
const LEVEL_UP_FIRST_MS = 2000;
const LEVEL_UP_GAP_MS = 1300;
const END_AFTER_WIN_MS = 2400;
const END_AFTER_LOSS_MS = 1800;

// Your Pokemon fight one at a time in the order you picked. A Pokemon that
// wins stays in to face the opponent's next one; one that loses is replaced
// by your next pick against the same opponent.
const BattleScreen = ({ team, opponents, trainerName, onEnd }: BattleScreenProps) => {
  const [selecting, setSelecting] = useState(team.length > 1);
  const [selected, setSelected] = useState<Pokemon[]>(team.length === 1 ? [team[0]] : []);
  const [activeIdx, setActiveIdx] = useState(0);
  const [opponentIdx, setOpponentIdx] = useState(0);
  const [message, setMessage] = useState(
    trainerName
      ? `${trainerName} sent out ${opponents[0].species.name} (Lv ${opponents[0].level})!`
      : `A wild ${opponents[0].species.name} (Lv ${opponents[0].level}) appeared!`
  );
  const [attacking, setAttacking] = useState(false);
  const [opponentFainted, setOpponentFainted] = useState(false);
  const [activeFainted, setActiveFainted] = useState(false);
  const opponent = opponents[opponentIdx];

  // Every step of the sequence is a timeout. Track them so none fire after
  // the battle screen closes.
  const timers = useRef<number[]>([]);
  const after = (ms: number, fn: () => void) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
  useEffect(() => () => timers.current.forEach(window.clearTimeout), []);

  // Each opponent cries as it's sent out.
  useEffect(() => {
    sounds.pokemonCry(opponent.species);
  }, [opponent]);

  const runAttack = (party: Pokemon[], idx: number, oppIdx: number) => {
    const active = party[idx];
    setActiveIdx(idx);
    setAttacking(true);
    setMessage(`${active.species.name} attacks!`);
    sounds.pokemonCry(active.species);

    after(ATTACK_MS, () => {
      setAttacking(false);
      const { outcome, explanation } = resolveBattle(active, opponents[oppIdx]);
      if (explanation) setMessage(explanation);

      after(explanation ? EXPLANATION_MS : 0, () => {
        if (outcome === "lose") faint(party, idx, oppIdx);
        else if (oppIdx + 1 < opponents.length) defeatOpponent(party, idx, oppIdx);
        else finishWin(party.slice(0, idx + 1));
      });
    });
  };

  // One of the trainer's Pokemon is down, but they have more.
  const defeatOpponent = (party: Pokemon[], idx: number, oppIdx: number) => {
    setOpponentFainted(true);
    setMessage(`${trainerName}'s ${opponents[oppIdx].species.name} fainted!`);
    sounds.faint();
    after(FAINT_MS, () => {
      const next = oppIdx + 1;
      setOpponentIdx(next);
      setOpponentFainted(false);
      setMessage(`${trainerName} sent out ${opponents[next].species.name} (Lv ${opponents[next].level})!`);
      after(SEND_OUT_MS, () => runAttack(party, idx, next));
    });
  };

  const finishWin = (fought: Pokemon[]) => {
    const last = opponents[opponents.length - 1];
    setOpponentFainted(true);
    setMessage(
      trainerName
        ? `You defeated ${trainerName}!`
        : `You won! ${last.species.isLegendary ? "The legendary " : ""}${last.species.name} was caught!`
    );
    sounds.victory();
    if (!trainerName) after(700, () => sounds.catchSound());

    const leveled = rollLevelUps(team, fought);
    leveled.forEach((p, i) =>
      after(LEVEL_UP_FIRST_MS + i * LEVEL_UP_GAP_MS, () => {
        setMessage(`${p.species.name} grew to Lv ${Math.min(MAX_LEVEL, p.level + 1)}!`);
        sounds.levelUp();
      })
    );
    after(END_AFTER_WIN_MS + leveled.length * LEVEL_UP_GAP_MS, () =>
      onEnd("win", leveled.map((p) => p.uid))
    );
  };

  const faint = (party: Pokemon[], idx: number, oppIdx: number) => {
    setActiveFainted(true);
    setMessage(`${party[idx].species.name} fainted!`);
    sounds.faint();
    after(FAINT_MS, () => {
      setActiveFainted(false);
      const next = idx + 1;
      if (next < party.length) {
        setMessage(`Go, ${party[next].species.name}!`);
        after(NEXT_UP_MS, () => runAttack(party, next, oppIdx));
        return;
      }
      setMessage(trainerName ? `You're out of Pokemon! ${trainerName} wins.` : "You have no more Pokemon! You lost!");
      sounds.defeat();
      after(END_AFTER_LOSS_MS, () => onEnd("lose", []));
    });
  };

  const startFight = (party: Pokemon[]) => {
    setSelecting(false);
    setMessage(`Go, ${party[0].species.name}!`);
    after(SEND_OUT_MS, () => runAttack(party, 0, 0));
  };

  // With a single Pokemon there's nothing to choose, so the fight starts itself.
  useEffect(() => {
    if (team.length === 1) after(800, () => startFight([team[0]]));
  }, []);

  const toggleSelect = (p: Pokemon) => {
    setSelected((prev) =>
      prev.some((s) => s.uid === p.uid)
        ? prev.filter((s) => s.uid !== p.uid)
        : prev.length < MAX_PARTY
          ? [...prev, p]
          : prev
    );
  };

  if (selecting) {
    return (
      <PartySelect
        team={team}
        selected={selected}
        opponents={opponents}
        trainerName={trainerName}
        onToggle={toggleSelect}
        onStart={() => {
          if (selected.length === 0) return;
          sounds.select();
          startFight(selected);
        }}
      />
    );
  }

  const active = selected[activeIdx];
  return (
    <div className={styles.battle}>
      <div className={styles.battleGlow} />
      <div className={styles.battleScanlines} />

      <div className={styles.arena}>
        <div className={styles.opponentSide}>
          {opponents.length > 1 && <TeamQueue team={opponents} activeIdx={opponentIdx} />}
          <div className={styles.fighter}>
            <StatBar pokemon={opponent} side="opponent" />
            <PokemonSprite
              species={opponent.species}
              size={SPRITE_SIZE}
              sparkles={!!opponent.species.isLegendary}
              className={`${styles.fighterSprite} ${attacking ? styles.lunge : ""} ${
                opponentFainted ? styles.fainted : ""
              }`}
            />
          </div>
        </div>

        <div className={styles.playerSide}>
          <div className={styles.fighter}>
            <PokemonSprite
              species={active.species}
              size={SPRITE_SIZE}
              className={`${styles.fighterSprite} ${attacking ? styles.bounce : ""} ${
                activeFainted ? styles.faintedTilted : ""
              }`}
            />
            <StatBar pokemon={active} side="yours" />
          </div>
          {selected.length > 1 && <TeamQueue team={selected} activeIdx={activeIdx} />}
        </div>

        <div className={styles.battleMessage}>
          <p className={styles.battleMessageText}>{message}</p>
        </div>
      </div>
    </div>
  );
};

// A short list of a side's Pokemon: done ones crossed out, the active one lit.
const TeamQueue = ({ team, activeIdx }: { team: Pokemon[]; activeIdx: number }) => (
  <div className={styles.queue}>
    {team.map((p, i) => (
      <div
        key={p.uid}
        className={`${styles.queueItem} ${
          i === activeIdx ? styles.queueActive : i < activeIdx ? styles.queueDone : ""
        }`}
      >
        {i + 1}. {p.species.name}
      </div>
    ))}
  </div>
);

const StatBar = ({ pokemon, side }: { pokemon: Pokemon; side: "yours" | "opponent" }) => {
  const legendary = !!pokemon.species.isLegendary;
  const variant = legendary ? styles.statLegendary : side === "yours" ? styles.statYours : "";
  return (
    <div className={`${styles.statBar} ${variant}`}>
      <div className={styles.statHeader}>
        <span className={styles.statName}>
          {legendary && "★ "}
          {pokemon.species.name}
        </span>
        <span className={`${styles.statType} ${legendary ? styles.statTypeLegendary : ""}`}>
          {pokemon.species.type}
        </span>
      </div>
      <div className={`${styles.level} ${styles.statLevel}`}>Lv {pokemon.level}</div>
    </div>
  );
};

interface PartySelectProps {
  team: Pokemon[];
  selected: Pokemon[];
  opponents: Pokemon[];
  trainerName?: string;
  onToggle: (p: Pokemon) => void;
  onStart: () => void;
}

const PartySelect = ({ team, selected, opponents, trainerName, onToggle, onStart }: PartySelectProps) => (
  <div className={`${styles.battle} ${styles.battlePadded}`}>
    <div className={styles.battleGlow} />

    <div className={styles.party}>
      <div className={styles.partyHeader}>
        <p className={`${styles.eyebrow} ${styles.partyEyebrow}`}>
          {trainerName ? `${trainerName} wants to battle!` : "Wild Encounter"}
        </p>
        <h2 className={styles.partyTitle}>
          {opponents.map((o, i) => (
            <span key={o.uid}>
              {i > 0 && <span className={styles.muted}>, </span>}
              {o.species.isLegendary && "★ "}
              {o.species.name} <span className={styles.gold}>Lv {o.level}</span>
            </span>
          ))}
        </h2>
        <p className={styles.partyHint}>
          Choose up to {MAX_PARTY} Pokemon for your battle team. They'll fight in the order picked.
        </p>
      </div>

      <div className={styles.partyGrid}>
        {team.map((p) => {
          const order = selected.findIndex((s) => s.uid === p.uid);
          return (
            <button
              key={p.uid}
              onClick={() => onToggle(p)}
              className={`${styles.partyCard} ${order !== -1 ? styles.partyCardPicked : ""}`}
            >
              <PokemonSprite species={p.species} size={40} className={styles.noShrink} />
              <div className={styles.info}>
                <div className={styles.cardName}>
                  {p.species.isLegendary && "★ "}
                  {p.species.name}
                </div>
                <div className={styles.level}>Lv {p.level}</div>
              </div>
              {order !== -1 && <div className={styles.pickOrder}>{order + 1}</div>}
            </button>
          );
        })}
      </div>

      <div className={styles.fightRow}>
        <button onClick={onStart} disabled={selected.length === 0} className={styles.fightButton}>
          FIGHT ({selected.length}/{MAX_PARTY})
        </button>
      </div>
    </div>
  </div>
);

export default BattleScreen;
