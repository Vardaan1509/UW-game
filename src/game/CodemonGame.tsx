import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  TILE_SIZE,
  MAPS,
  SPAWN,
  isSolid,
  isTallGrass,
  buildingAt,
  warpAt,
  bumpMessage,
  examineMessage,
} from "./world";
import type { Direction, MapId, Warp } from "./world";
import {
  drawTileCached,
  drawCharacter,
  drawBuildingLabel,
  drawMapLabel,
  drawCodemon,
  drawTrain,
  drawCrossingLights,
  fitCanvas,
} from "./sprites";
import { npcs, npcsOnMap } from "./npcs";
import type { NPC } from "./npcs";
import { MAX_LEVEL, SPECIES, addToTeam, hasLegendary, makeCodemon, rollWildEncounter } from "./codemon";
import type { Codemon } from "./codemon";
import { sounds } from "./sounds";
import { useLatest, useTimers } from "./hooks";
import { CollapseIcon, ExpandIcon, KeyboardIcon, SoundOffIcon, SoundOnIcon } from "./icons";
import BattleScreen from "./BattleScreen";
import CodemonHUD, { TradeModal } from "./CodemonHUD";
import NamePromptModal from "./NamePromptModal";
import TouchControls from "./TouchControls";
import type { TouchDir } from "./TouchControls";
import TunnelOverlay from "./TunnelOverlay";
import styles from "./game.module.css";

const DIRS: Record<Direction, { dx: number; dy: number }> = {
  0: { dx: 0, dy: 1 },
  1: { dx: 0, dy: -1 },
  2: { dx: -1, dy: 0 },
  3: { dx: 1, dy: 0 },
};
const OPPOSITE: Record<Direction, Direction> = { 0: 1, 1: 0, 2: 3, 3: 2 };

const MOVE_KEYS: [Direction, string[]][] = [
  [1, ["arrowup", "w"]],
  [0, ["arrowdown", "s"]],
  [2, ["arrowleft", "a"]],
  [3, ["arrowright", "d"]],
];
const ACTION_KEYS = [" ", "e", "enter"];
const GAME_KEYS = new Set([...MOVE_KEYS.flatMap(([, keys]) => keys), ...ACTION_KEYS]);
const TOUCH_KEY: Record<TouchDir, string> = {
  up: "arrowup",
  down: "arrowdown",
  left: "arrowleft",
  right: "arrowright",
};

const MOVE_MS = 160;
const ENCOUNTER_CHANCE = 0.28;
const REPEL_MS = 30_000;
const FADE_MS = 200;
const FAINT_MS = 900;
const TOAST_MS = 2400;
const BUMP_COOLDOWN_MS = 1200;
const ANIM_TICK_MS = 400;
const MAX_FRAME_MS = 50; // a long pause (background tab) shouldn't jump the trains forward

// ============ NPC MOVEMENT ============

const NPC_MOVE_MS = 300;
const NPC_PAUSE_MIN_MS = 1200;
const NPC_PAUSE_MAX_MS = 3800;
const NPC_LOOK_AROUND_CHANCE = 0.3; // sometimes they only turn instead of stepping
const NPC_TALK_PAUSE_MS = 2500;

interface Mover {
  tileX: number;
  tileY: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  moveStart: number;
  moving: boolean;
  facing: Direction;
  walkFrame: number;
}

interface NPCState extends Mover {
  nextMoveAt: number;
}

const createMover = (x: number, y: number, facing: Direction): Mover => ({
  tileX: x,
  tileY: y,
  fromX: x,
  fromY: y,
  toX: x,
  toY: y,
  moveStart: 0,
  moving: false,
  facing,
  walkFrame: 0,
});

const startStep = (m: Mover, x: number, y: number, now: number) => {
  m.fromX = m.tileX;
  m.fromY = m.tileY;
  m.toX = x;
  m.toY = y;
  m.tileX = x;
  m.tileY = y;
  m.moveStart = now;
  m.moving = true;
  m.walkFrame = m.walkFrame === 0 ? 1 : 0;
};

// Where a mover is drawn right now, partway between tiles while stepping.
const renderPosition = (m: Mover, now: number, durationMs: number) => {
  if (!m.moving) return { x: m.tileX, y: m.tileY };
  const t = Math.min(1, (now - m.moveStart) / durationMs);
  return { x: m.fromX + (m.toX - m.fromX) * t, y: m.fromY + (m.toY - m.fromY) * t };
};

// A stepping mover occupies both the tile it left and the tile it's entering.
const occupies = (m: Mover, x: number, y: number) =>
  (m.tileX === x && m.tileY === y) || (m.moving && m.fromX === x && m.fromY === y);

const createNPCStates = (now: number): Record<string, NPCState> =>
  Object.fromEntries(
    npcs.map((n) => [
      n.id,
      { ...createMover(n.x, n.y, n.facing ?? 0), nextMoveAt: now + 1000 + Math.random() * 3000 },
    ])
  );

// Tiles next to a door. Wanderers keep off them so they never block one.
const WARP_FRONTS = Object.fromEntries(
  Object.values(MAPS).map((m) => [
    m.id,
    new Set(
      m.warps.flatMap((w) =>
        Object.values(DIRS).map(({ dx, dy }) => `${w.x + dx},${w.y + dy}`)
      )
    ),
  ])
) as Record<MapId, Set<string>>;

// ============ ION TRAINS ============

const TRAIN_LENGTH = 6; // tiles
const TRAIN_SPEED = 6; // tiles per second
const TRAIN_IDLE_MIN_MS = 4000;
const TRAIN_IDLE_MAX_MS = 10000;
const TRAIN_ENTRY_MARGIN = 2.5; // can't step onto a crossing with a train this close
const TRAIN_LIGHTS_MARGIN = 7; // crossing lights flash when a train is this close
const TRAIN_BELL_RANGE = 9; // the bell is heard within this many rows of the tracks

interface Train {
  row: number;
  dir: 1 | -1;
  x: number; // left edge, in tiles
  running: boolean;
  idleUntil: number;
}

const randomTrainIdle = () =>
  TRAIN_IDLE_MIN_MS + Math.random() * (TRAIN_IDLE_MAX_MS - TRAIN_IDLE_MIN_MS);

// The north track runs west and the south track runs east.
const createTrains = (now: number): Train[] =>
  MAPS.campus.trackRows.map((row, i) => ({
    row,
    dir: i === 0 ? -1 : 1,
    x: 0,
    running: false,
    idleUntil: now + 2000 + i * 3500,
  }));

const trainNear = (t: Train, tileX: number, margin: number) =>
  t.running && t.x < tileX + 1 + margin && t.x + TRAIN_LENGTH > tileX - margin;

// ============ DIALOGUE ============

interface DialogueState {
  npc: NPC;
  line: number;
  extraLines: string[] | null; // replaces npc.dialogue when set
  choiceShown: boolean;
  isRepeat?: boolean;
  isLegendaryReview?: boolean;
  openedAt: number;
}

const openDialogue = (
  npc: NPC,
  extra: Partial<Pick<DialogueState, "extraLines" | "isRepeat" | "isLegendaryReview">> = {}
): DialogueState => ({
  npc,
  line: 0,
  extraLines: null,
  choiceShown: false,
  openedAt: performance.now(),
  ...extra,
});

// The choice appears at the end of the first conversation, or at the end of
// the repeat conversation for NPCs that offer it again.
const choiceAvailable = (s: DialogueState) =>
  !!s.npc.choice && (!s.extraLines || (!!s.isRepeat && !!s.npc.repeatOffersChoice));

// On phones the tap that opens a dialogue can also land on the dialogue box
// and skip the first line, so advancing is ignored this soon after opening.
const OPEN_GUARD_MS = 350;

interface BattleState {
  team: Codemon[];
  opponents: Codemon[];
  trainer?: NPC;
}

const CodemonGame = () => {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const after = useTimers();

  const [playerName, setPlayerName] = useState<string | null>(null);
  const [team, setTeam] = useState<Codemon[]>([]);
  const [repels, setRepels] = useState(0);
  const [repelUntil, setRepelUntil] = useState<number | null>(null);
  const [dialogue, setDialogue] = useState<DialogueState | null>(null);
  const [battle, setBattle] = useState<BattleState | null>(null);
  const [trading, setTrading] = useState(false);
  const [golden, setGolden] = useState(false); // earned by showing a legendary to Vardaan
  const [isChampion, setIsChampion] = useState(false);
  const [tunnel, setTunnel] = useState<{ caption: string; warp: Warp } | null>(null);
  const [fading, setFading] = useState(false);
  const [fainted, setFainted] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [muted, setMuted] = useState(() => sounds.isMuted());
  const [isTouch, setIsTouch] = useState(false);
  const [expanded, setExpanded] = useState(false); // filling the screen instead of its box on the page
  const [active, setActive] = useState(false); // the player last clicked or tabbed into the game

  // Anything that pauses walking. Fading is tracked separately in a ref
  // because it has to take effect within the same frame.
  const overlayOpen =
    playerName === null || !!dialogue || !!battle || trading || !!tunnel || fainted;

  const playerNameRef = useLatest(playerName);
  const teamRef = useLatest(team);
  const repelsRef = useLatest(repels);
  const repelUntilRef = useLatest(repelUntil);
  const dialogueRef = useLatest(dialogue);
  const goldenRef = useLatest(golden);
  const isChampionRef = useLatest(isChampion);
  const overlayOpenRef = useLatest(overlayOpen);
  const keysEnabledRef = useLatest(active || expanded);
  const fadingRef = useRef(false);

  const player = useRef<Mover>(createMover(SPAWN.x, SPAWN.y, SPAWN.facing));
  const mapIdRef = useRef<MapId>("campus");
  const npcStates = useRef<Record<string, NPCState>>(createNPCStates(performance.now()));
  const trains = useRef<Train[]>(createTrains(performance.now()));
  const keys = useRef<Set<string>>(new Set());
  const animFrame = useRef(0);
  const talkedTo = useRef<Set<string>>(new Set());
  const giftGiven = useRef<Set<string>>(new Set());
  const defeatedTrainers = useRef<Set<string>>(new Set());
  const toastTimer = useRef<number | null>(null);
  const lastBump = useRef({ text: "", at: 0 });

  useEffect(() => {
    setIsTouch(window.matchMedia?.("(pointer: coarse)").matches || "ontouchstart" in window);
  }, []);

  // Phones only allow audio to start inside a real gesture. A finger's
  // pointerdown doesn't count, but pointerup, touchend and keydown do.
  useEffect(() => {
    const unlock = () => sounds.unlock();
    const events = ["pointerup", "touchend", "keydown", "click"] as const;
    events.forEach((ev) => window.addEventListener(ev, unlock, { passive: true }));
    return () => events.forEach((ev) => window.removeEventListener(ev, unlock));
  }, []);

  // When an overlay opens, the touch controls disappear before their
  // pointer-up can fire. Clearing held keys stops the player walking on
  // by themselves once the overlay closes.
  useEffect(() => {
    if (overlayOpen) keys.current.clear();
  }, [overlayOpen]);

  // Keys released while the window is in the background never send a keyup.
  useEffect(() => {
    const clear = () => keys.current.clear();
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", clear);
    return () => {
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", clear);
    };
  }, []);

  // The game sits on a page with other content, so it only takes the
  // keyboard after the player clicks or tabs into it, and lets go when they
  // click or tab somewhere else. Otherwise the arrow keys and Space would
  // stop scrolling the page.
  useEffect(() => {
    const track = (e: Event) => setActive(!!rootRef.current?.contains(e.target as Node));
    document.addEventListener("pointerdown", track);
    document.addEventListener("focusin", track);
    return () => {
      document.removeEventListener("pointerdown", track);
      document.removeEventListener("focusin", track);
    };
  }, []);

  useEffect(() => {
    if (!active && !expanded) keys.current.clear();
  }, [active, expanded]);

  // Expanding uses real fullscreen where the browser allows it (not on
  // iPhones), and otherwise just covers the window. Leaving fullscreen with
  // Esc shrinks the game back into the page.
  const toggleExpanded = useCallback(() => {
    sounds.select();
    if (expanded) {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
      setExpanded(false);
      return;
    }
    setExpanded(true);
    rootRef.current?.requestFullscreen?.().catch(() => undefined);
  }, [expanded]);

  useEffect(() => {
    if (!expanded) return;
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) setExpanded(false);
    };
    // Stops the page behind from scrolling while the game covers it.
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, [expanded]);

  useEffect(
    () => () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
      sounds.close();
    },
    []
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), TOAST_MS);
  }, []);

  // Holding a direction against a wall tries the move every frame, so the
  // same message is only shown again after a cooldown.
  const bump = useCallback(
    (text: string) => {
      const now = performance.now();
      if (lastBump.current.text === text && now - lastBump.current.at < BUMP_COOLDOWN_MS) return;
      lastBump.current = { text, at: now };
      showToast(text);
    },
    [showToast]
  );

  const placePlayer = useCallback((mapId: MapId, x: number, y: number, facing: Direction) => {
    mapIdRef.current = mapId;
    player.current = createMover(x, y, facing);
  }, []);

  const respawn = useCallback(() => placePlayer("campus", SPAWN.x, SPAWN.y, SPAWN.facing), [placePlayer]);

  // ============ DOORS AND THE TUNNEL ============

  const arrive = useCallback(
    (w: Warp) => {
      placePlayer(w.to, w.toX, w.toY, w.facing);
      showToast(MAPS[w.to].name);
      // Fade back in on the next tick, once the new room has started drawing.
      after(0, () => {
        setFading(false);
        fadingRef.current = false;
      });
    },
    [after, placePlayer, showToast]
  );

  const warpTo = useCallback(
    (w: Warp) => {
      if (fadingRef.current) return;
      fadingRef.current = true;
      setFading(true);
      sounds.door();
      after(FADE_MS, () => {
        if (w.tunnel) {
          sounds.tunnel();
          setTunnel({ caption: w.tunnel, warp: w });
        } else {
          arrive(w);
        }
      });
    },
    [after, arrive]
  );

  const tunnelRef = useLatest(tunnel);
  const finishTunnel = useCallback(() => {
    const current = tunnelRef.current;
    if (!current) return;
    tunnelRef.current = null;
    setTunnel(null);
    arrive(current.warp);
  }, [arrive, tunnelRef]);

  // ============ WHO'S WHERE ============

  const npcAt = useCallback((x: number, y: number, mapId: MapId = mapIdRef.current) => {
    return npcsOnMap(mapId).find(
      (n) => !(n.hideAfterGift && giftGiven.current.has(n.id)) && occupies(npcStates.current[n.id], x, y)
    );
  }, []);

  // ============ ITEMS AND CODEMON ============

  const giveCodemon = useCallback(
    (speciesId: string) => {
      const gift = makeCodemon(speciesId);
      setTeam((prev) => addToTeam(prev, gift));
      sounds.give();
      showToast(`Got ${gift.species.name} (Lv ${gift.level})!`);
    },
    [showToast]
  );

  // A new spray adds 30 seconds on top of one that's still running.
  const applyRepel = useCallback(() => {
    setRepelUntil((prev) => Math.max(prev ?? 0, Date.now()) + REPEL_MS);
  }, []);

  const spendRepel = useCallback(() => {
    if (repelsRef.current <= 0) return;
    setRepels((n) => n - 1);
    applyRepel();
    sounds.select();
    showToast("Used a Repel Spray. Wild Codemons will stay away for 30 seconds.");
  }, [applyRepel, repelsRef, showToast]);

  const tradeForRepel = useCallback(
    (traded: Codemon) => {
      setTrading(false);
      // The trade screen already blocks these, so this only guards misuse.
      if (traded.species.isLegendary || teamRef.current.length <= 1) return;
      setTeam((prev) => prev.filter((p) => p.uid !== traded.uid));
      applyRepel();
      sounds.give();
      showToast(`Traded ${traded.species.name} for a Repel Spray!`);
    },
    [applyRepel, showToast, teamRef]
  );

  // ============ MOVEMENT ============

  const startEncounter = useCallback(() => {
    if (repelUntilRef.current !== null && Date.now() < repelUntilRef.current) return;
    // Pause right away. The game loop reads this ref before React re-renders,
    // and the player shouldn't take another step in the meantime.
    overlayOpenRef.current = true;
    if (teamRef.current.length === 0) {
      sounds.faint();
      setFainted(true);
      after(FAINT_MS, () => {
        respawn();
        setFainted(false);
        showToast("You fainted with no Codemons! Talk to Vardaan outside E7 first.");
      });
      return;
    }
    sounds.encounter();
    setBattle({ team: teamRef.current, opponents: [rollWildEncounter()] });
  }, [after, overlayOpenRef, repelUntilRef, respawn, showToast, teamRef]);

  const tryMove = useCallback(
    (direction: Direction) => {
      const p = player.current;
      p.facing = direction;
      const map = MAPS[mapIdRef.current];
      const nx = p.tileX + DIRS[direction].dx;
      const ny = p.tileY + DIRS[direction].dy;
      if (nx < 0 || nx >= map.width || ny < 0 || ny >= map.height) return;

      const warp = warpAt(map, nx, ny);
      if (warp) {
        warpTo(warp);
        return;
      }
      const tile = map.tiles[ny][nx];
      if (isSolid(tile)) {
        const msg = bumpMessage(map, nx, ny);
        if (msg) bump(msg);
        return;
      }
      if (npcAt(nx, ny)) return;
      if (tile === "trackCrossing") {
        const train = trains.current.find((t) => t.row === ny);
        if (train && trainNear(train, nx, TRAIN_ENTRY_MARGIN)) {
          bump("Wait for the ION to pass!");
          return;
        }
      }
      startStep(p, nx, ny, performance.now());
      sounds.step();
    },
    [bump, npcAt, warpTo]
  );

  // ============ TALKING ============

  const advanceDialogue = useCallback(() => {
    const state = dialogueRef.current;
    if (!state || state.choiceShown) return;
    if (performance.now() - state.openedAt < OPEN_GUARD_MS) return;

    const lines = state.extraLines ?? state.npc.dialogue;
    if (state.line < lines.length - 1) {
      setDialogue({ ...state, line: state.line + 1 });
      sounds.talk();
      return;
    }
    if (choiceAvailable(state)) {
      setDialogue({ ...state, choiceShown: true });
      return;
    }

    const npc = state.npc;
    setDialogue(null);
    talkedTo.current.add(npc.id);
    if (npc.givesCodemon && !giftGiven.current.has(npc.id)) {
      giftGiven.current.add(npc.id);
      giveCodemon(npc.givesCodemon);
    }
    if (state.isLegendaryReview) {
      setGolden(true);
      sounds.fanfare();
      showToast("Your name now shines gold!");
    }
  }, [dialogueRef, giveCodemon, showToast]);

  const chooseOption = useCallback(
    (index: number) => {
      const state = dialogueRef.current;
      const option = state?.npc.choice?.options[index];
      if (!state || !option) return;
      sounds.select();

      const trainer = state.npc.trainer;
      if (option.startsBattle && trainer) {
        if (teamRef.current.length === 0) {
          setDialogue({
            ...state,
            extraLines: ["You don't have any Codemons yet! Talk to Vardaan outside E7 first."],
            line: 0,
            choiceShown: false,
            isRepeat: false,
          });
          return;
        }
        talkedTo.current.add(state.npc.id);
        setDialogue(null);
        sounds.encounter();
        setBattle({
          team: teamRef.current,
          opponents: trainer.team.map((p) => makeCodemon(p.codemonId, p.level)),
          trainer: state.npc,
        });
        return;
      }
      setDialogue({ ...state, extraLines: option.responseLines, line: 0, choiceShown: false, isRepeat: false });
    },
    [dialogueRef, teamRef]
  );

  const talkTo = useCallback((npc: NPC) => {
    sounds.talk();
    const s = npcStates.current[npc.id];
    s.facing = OPPOSITE[player.current.facing];
    s.nextMoveAt = performance.now() + NPC_TALK_PAUSE_MS;

    const met = talkedTo.current.has(npc.id);
    if (npc.trainer && defeatedTrainers.current.has(npc.id)) {
      setDialogue(openDialogue(npc, { extraLines: npc.trainer.defeatedLines }));
    } else if (npc.legendaryReview && met && !goldenRef.current && hasLegendary(teamRef.current)) {
      setDialogue(openDialogue(npc, { extraLines: npc.legendaryReview, isLegendaryReview: true }));
    } else if (met && isChampionRef.current && npc.dialogueChampion) {
      setDialogue(openDialogue(npc, { extraLines: npc.dialogueChampion }));
    } else if (met && npc.dialogueRepeat) {
      setDialogue(openDialogue(npc, { extraLines: npc.dialogueRepeat, isRepeat: true }));
    } else {
      setDialogue(openDialogue(npc));
    }
  }, [goldenRef, isChampionRef, teamRef]);

  const interact = useCallback(() => {
    if (dialogueRef.current) {
      advanceDialogue();
      return;
    }
    if (overlayOpenRef.current || fadingRef.current) return;

    const p = player.current;
    const map = MAPS[mapIdRef.current];
    const nx = p.tileX + DIRS[p.facing].dx;
    const ny = p.tileY + DIRS[p.facing].dy;

    const npc = npcAt(nx, ny);
    if (npc) {
      talkTo(npc);
      return;
    }
    if (warpAt(map, nx, ny)) return;
    const msg = examineMessage(map, nx, ny);
    if (msg) showToast(msg);
  }, [advanceDialogue, dialogueRef, npcAt, overlayOpenRef, showToast, talkTo]);

  // ============ KEYBOARD ============

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (!keysEnabledRef.current) return;
      // Leave browser shortcuts like Ctrl+S and Ctrl+D alone.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Let the name box receive keys normally.
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      const k = e.key.toLowerCase();
      if (!GAME_KEYS.has(k)) return;
      e.preventDefault();
      keys.current.add(k);
      // Holding the action key shouldn't skip through a whole conversation.
      if (ACTION_KEYS.includes(k) && !e.repeat) interact();
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [interact, keysEnabledRef]);

  const pressDir = useCallback((dir: TouchDir) => keys.current.add(TOUCH_KEY[dir]), []);
  const releaseDir = useCallback((dir: TouchDir) => keys.current.delete(TOUCH_KEY[dir]), []);

  // ============ WORLD UPDATES ============

  // Trains keep running while you're indoors. On campus they stop rather
  // than run through the player.
  const updateTrains = useCallback((now: number, dt: number) => {
    const width = MAPS.campus.width;
    const p = player.current;
    const onCampus = mapIdRef.current === "campus";
    for (const t of trains.current) {
      if (!t.running) {
        if (now >= t.idleUntil) {
          t.running = true;
          t.x = t.dir === 1 ? -TRAIN_LENGTH - 1 : width + 1;
          if (onCampus && Math.abs(p.tileY - t.row) <= TRAIN_BELL_RANGE) sounds.trainBell();
        }
        continue;
      }
      // Columns the player covers on this track, including the tile they're stepping off.
      const playerColumns: number[] = [];
      if (onCampus) {
        if (p.tileY === t.row) playerColumns.push(p.tileX);
        if (p.moving && p.fromY === t.row) playerColumns.push(p.fromX);
      }
      const nx = t.x + (t.dir * TRAIN_SPEED * dt) / 1000;
      if (!playerColumns.some((col) => nx < col + 1 && nx + TRAIN_LENGTH > col)) t.x = nx;
      if (t.dir === 1 ? t.x > width + 1 : t.x + TRAIN_LENGTH < -1) {
        t.running = false;
        t.idleUntil = now + randomTrainIdle();
      }
    }
  }, []);

  // Wanderers stroll inside their area. A step in progress always finishes,
  // but new steps only start while the game isn't paused.
  const updateNPCs = useCallback(
    (now: number, allowNewMoves: boolean) => {
      const mapId = mapIdRef.current;
      const map = MAPS[mapId];
      for (const n of npcsOnMap(mapId)) {
        const area = n.wander;
        if (!area) continue;
        const s = npcStates.current[n.id];
        if (s.moving) {
          if (now - s.moveStart >= NPC_MOVE_MS) s.moving = false;
          continue;
        }
        if (!allowNewMoves || now < s.nextMoveAt) continue;
        s.nextMoveAt = now + NPC_PAUSE_MIN_MS + Math.random() * (NPC_PAUSE_MAX_MS - NPC_PAUSE_MIN_MS);
        const dir = Math.floor(Math.random() * 4) as Direction;
        s.facing = dir;
        if (Math.random() < NPC_LOOK_AROUND_CHANCE) continue;

        const nx = s.tileX + DIRS[dir].dx;
        const ny = s.tileY + DIRS[dir].dy;
        const tile = map.tiles[ny]?.[nx];
        const allowed =
          nx >= area.x &&
          nx < area.x + area.w &&
          ny >= area.y &&
          ny < area.y + area.h &&
          tile !== undefined &&
          !isSolid(tile) &&
          !isTallGrass(tile) &&
          tile !== "trackCrossing" &&
          !WARP_FRONTS[mapId].has(`${nx},${ny}`) &&
          !(mapId === "campus" && nx === SPAWN.x && ny === SPAWN.y) &&
          !occupies(player.current, nx, ny) &&
          !npcAt(nx, ny, mapId);
        if (allowed) startStep(s, nx, ny, now);
      }
    },
    [npcAt]
  );

  // ============ GAME LOOP ============

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let lastAnimTick = 0;
    let lastFrame = performance.now();

    // Nothing is drawn or updated while the game is scrolled out of view.
    let onScreen = true;
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
    });
    if (rootRef.current) observer.observe(rootRef.current);

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (!onScreen) {
        lastFrame = now;
        return;
      }
      const dt = Math.min(now - lastFrame, MAX_FRAME_MS);
      lastFrame = now;
      const p = player.current;
      const map = MAPS[mapIdRef.current];
      const onCampus = map.id === "campus";

      if (now - lastAnimTick > ANIM_TICK_MS) {
        animFrame.current = (animFrame.current + 1) % 2;
        lastAnimTick = now;
      }

      if (p.moving && now - p.moveStart >= MOVE_MS) {
        p.moving = false;
        if (isTallGrass(map.tiles[p.tileY][p.tileX]) && Math.random() < ENCOUNTER_CHANCE) startEncounter();
      }
      if (!p.moving && !overlayOpenRef.current && !fadingRef.current) {
        const held = MOVE_KEYS.find(([, ks]) => ks.some((k) => keys.current.has(k)));
        if (held) tryMove(held[0]);
      }
      const paused = overlayOpenRef.current || fadingRef.current;

      updateTrains(now, dt);
      updateNPCs(now, !paused);

      // Camera follows the player, stops at the map edges, and centres maps
      // smaller than the screen. Rounding keeps the tiles pixel-aligned.
      const pos = renderPosition(p, now, MOVE_MS);
      const { width: viewW, height: viewH } = fitCanvas(ctx);
      const tilesW = viewW / TILE_SIZE;
      const tilesH = viewH / TILE_SIZE;
      const camX =
        map.width < tilesW
          ? (map.width - tilesW) / 2
          : Math.max(0, Math.min(map.width - tilesW, pos.x - tilesW / 2 + 0.5));
      const camY =
        map.height < tilesH
          ? (map.height - tilesH) / 2
          : Math.max(0, Math.min(map.height - tilesH, pos.y - tilesH / 2 + 0.5));
      const camPxX = Math.round(camX * TILE_SIZE);
      const camPxY = Math.round(camY * TILE_SIZE);
      const sx = (tx: number) => tx * TILE_SIZE - camPxX;
      const sy = (ty: number) => ty * TILE_SIZE - camPxY;

      ctx.fillStyle = map.background;
      ctx.fillRect(0, 0, viewW, viewH);

      const startTx = Math.max(0, Math.floor(camX) - 1);
      const endTx = Math.min(map.width, Math.ceil(camX + tilesW) + 1);
      const startTy = Math.max(0, Math.floor(camY) - 1);
      const endTy = Math.min(map.height, Math.ceil(camY + tilesH) + 1);
      const visible = (x: number, y: number) => x >= startTx - 1 && x <= endTx && y >= startTy - 1 && y <= endTy;

      for (let ty = startTy; ty < endTy; ty++) {
        for (let tx = startTx; tx < endTx; tx++) {
          const tile = map.tiles[ty][tx];
          const building = tile.startsWith("building") ? buildingAt(map, tx, ty) : undefined;
          drawTileCached(ctx, tile, sx(tx), sy(ty), animFrame.current, building);
        }
      }
      for (const b of map.buildings) drawBuildingLabel(ctx, b, camPxX, camPxY);
      for (const l of map.labels) drawMapLabel(ctx, l.x, l.y, l.text, l.accent, camPxX, camPxY);

      const leftLampLit = Math.floor(now / ANIM_TICK_MS) % 2 === 0;
      for (const cb of map.crossbucks) {
        if (visible(cb.x, cb.y) && trains.current.some((t) => trainNear(t, cb.crossingX, TRAIN_LIGHTS_MARGIN))) {
          drawCrossingLights(ctx, sx(cb.x), sy(cb.y), leftLampLit);
        }
      }

      // Trains and characters are drawn by row, so whatever is further south
      // appears in front.
      const sprites: { y: number; draw: () => void }[] = [];
      const facedByPlayer = (x: number, y: number) =>
        !paused && x === p.tileX + DIRS[p.facing].dx && y === p.tileY + DIRS[p.facing].dy;

      if (onCampus) {
        for (const t of trains.current) {
          if (t.running) {
            sprites.push({ y: t.row + 0.5, draw: () => drawTrain(ctx, sx(t.x), sy(t.row), TRAIN_LENGTH, t.dir) });
          }
        }
      }

      for (const npc of npcsOnMap(map.id)) {
        if (npc.hideAfterGift && giftGiven.current.has(npc.id)) continue;
        const s = npcStates.current[npc.id];
        const at = renderPosition(s, now, NPC_MOVE_MS);
        if (!visible(at.x, at.y)) continue;
        sprites.push({
          y: at.y,
          draw: () => {
            const x = sx(at.x);
            const y = sy(at.y);
            if (npc.speciesId) {
              drawCodemon(ctx, x, y + Math.sin(now / 350) * 1.5, TILE_SIZE, SPECIES[npc.speciesId]);
            } else {
              drawCharacter(ctx, x, y, npc.color, npc.hair, s.facing, s.moving ? s.walkFrame : 0, npc.outfit);
            }
            if (facedByPlayer(s.tileX, s.tileY)) drawHint(ctx, x + TILE_SIZE / 2, y - 6, now);
            else if (npc.trainer && !defeatedTrainers.current.has(npc.id)) {
              drawTrainerBadge(ctx, x + TILE_SIZE / 2, y - 6, now);
            }
          },
        });
      }

      sprites.push({
        y: pos.y,
        draw: () => {
          const x = sx(pos.x);
          const y = sy(pos.y);
          const outfit = isChampionRef.current ? "champion" : "trainer";
          drawCharacter(ctx, x, y, "#0891b2", "#0f172a", p.facing, p.moving ? p.walkFrame : 0, outfit);
          const name = playerNameRef.current;
          if (name) drawNameLabel(ctx, x + TILE_SIZE / 2, y - 4, name, goldenRef.current);
        },
      });

      sprites.sort((a, b) => a.y - b.y);
      for (const s of sprites) s.draw();
    };

    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [goldenRef, isChampionRef, overlayOpenRef, playerNameRef, startEncounter, tryMove, updateNPCs, updateTrains]);

  // ============ BATTLE RESULTS ============

  const handleBattleEnd = useCallback(
    (result: "win" | "lose", leveledUpUids: string[]) => {
      if (!battle) return;
      // Read the team before any state changes. This runs from a timer, where
      // React 17 re-renders after every setState, so the ref would otherwise
      // already include the level-ups below.
      const teamBefore = teamRef.current;
      const leveled = new Set(leveledUpUids);
      const levelAfter = (p: Codemon) => (leveled.has(p.uid) ? Math.min(MAX_LEVEL, p.level + 1) : p.level);
      const levelUp = (prev: Codemon[]) =>
        prev.map((p) => (leveled.has(p.uid) ? { ...p, level: levelAfter(p) } : p));
      setBattle(null);

      // Trainers give a Repel Spray when beaten, and the Champion gives the
      // title. Losing to one just means a rematch later, so the player stays
      // where they are.
      const { trainer } = battle;
      if (trainer?.trainer) {
        if (leveled.size > 0) setTeam(levelUp);
        if (result === "win") {
          defeatedTrainers.current.add(trainer.id);
          if (trainer.trainer.isChampion) {
            setIsChampion(true);
            sounds.fanfare();
            showToast("You're the new Champion of the Waterloo region!");
          } else {
            setRepels((n) => n + 1);
            sounds.give();
            showToast("Got a Repel Spray!");
          }
        }
        const lines = result === "win" ? trainer.trainer.winLines : trainer.trainer.loseLines;
        setDialogue(openDialogue(trainer, { extraLines: lines }));
        return;
      }

      if (result === "lose") {
        showToast("You lost the battle. Returning to spawn.");
        respawn();
        return;
      }
      const opponent = battle.opponents[0];
      const name = opponent.species.name;
      const existing = teamBefore.find((p) => p.species.id === opponent.species.id);
      setTeam((prev) => addToTeam(levelUp(prev), opponent));
      const legendaryNote = !opponent.species.isLegendary
        ? ""
        : goldenRef.current
          ? " It's a legendary!"
          : " It's a legendary! Show it to Vardaan outside E7.";
      showToast(
        existing
          ? `Caught another ${name}! Your ${name} is now Lv ${Math.min(MAX_LEVEL, levelAfter(existing) + opponent.level)}.${legendaryNote}`
          : `Caught ${name} (Lv ${opponent.level})!${legendaryNote}`
      );
    },
    [battle, goldenRef, respawn, showToast, teamRef]
  );

  return (
    <div ref={rootRef} tabIndex={-1} className={`${styles.root} ${expanded ? styles.expanded : ""}`}>
      <canvas ref={canvasRef} className={styles.canvas} />

      <div className={styles.fade} style={{ opacity: fading ? 1 : 0 }} />

      <div className={styles.topButtons}>
        <button
          onClick={() => setMuted(sounds.toggle())}
          className={styles.iconButton}
          aria-label={muted ? "Unmute" : "Mute"}
        >
          {muted ? <SoundOffIcon className={styles.icon} /> : <SoundOnIcon className={styles.icon} />}
        </button>
        <button
          onClick={toggleExpanded}
          className={styles.iconButton}
          aria-label={expanded ? "Exit full screen" : "Full screen"}
        >
          {expanded ? <CollapseIcon className={styles.icon} /> : <ExpandIcon className={styles.icon} />}
        </button>
      </div>

      <CodemonHUD
        team={team}
        repelUntil={repelUntil}
        repels={repels}
        onUseRepel={spendRepel}
        onOpenTrade={() => setTrading(true)}
      />

      {!isTouch && (
        <div className={styles.controlsHelp}>
          <div className={styles.controlsTitle}>
            <KeyboardIcon className={styles.iconSmall} /> Controls
          </div>
          <div>WASD / Arrows: move</div>
          <div>Space / E: talk &amp; look</div>
        </div>
      )}

      {!isTouch && !active && !expanded && playerName !== null && (
        <div className={styles.focusHint}>Click the game to play</div>
      )}

      {fainted && <div className={styles.faintFlash} />}

      {toast && <div className={styles.toast}>{toast}</div>}

      {dialogue && (
        <DialogueBox state={dialogue} playerName={playerName} onAdvance={advanceDialogue} onChoose={chooseOption} />
      )}

      {battle && (
        <BattleScreen
          team={battle.team}
          opponents={battle.opponents}
          trainerName={battle.trainer?.name}
          onEnd={handleBattleEnd}
        />
      )}

      {trading && <TradeModal team={team} onCancel={() => setTrading(false)} onConfirm={tradeForRepel} />}

      {playerName === null && (
        <NamePromptModal
          eyebrow="Welcome to UW"
          title="What's your name?"
          footer="Your name will appear above your character."
          buttonLabel="Start"
          onSubmit={(name) => {
            // Pressing Enter in the auto-focused box counts as joining in, so
            // the keyboard works straight away.
            setActive(true);
            setPlayerName(name);
            sounds.select();
            showToast(`Welcome, ${name}!`);
          }}
        />
      )}

      {tunnel && <TunnelOverlay caption={tunnel.caption} onDone={finishTunnel} />}

      {isTouch && !overlayOpen && <TouchControls onPress={pressDir} onRelease={releaseDir} onAction={interact} />}
    </div>
  );
};

// ============ OVERLAY DRAWING ============

const GOLD = "#facc15";

// Bobbing "!" over whoever the player is facing.
const drawHint = (ctx: CanvasRenderingContext2D, cx: number, cy: number, now: number) => {
  const y = cy + Math.sin(now / 200) * 2;
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  ctx.arc(cx, y, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "#1e293b";
  ctx.font = "bold 12px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("!", cx, y + 1);
};

// Bobbing red diamond with crossed swords over trainers who still want to battle.
const drawTrainerBadge = (ctx: CanvasRenderingContext2D, cx: number, cy: number, now: number) => {
  const r = 8;
  ctx.save();
  ctx.translate(cx, cy + Math.sin(now / 300) * 1.5);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  ctx.fillStyle = "#ef4444";
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(r, 0);
  ctx.lineTo(0, r);
  ctx.lineTo(-r, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Two blades crossing in the middle.
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-3, -3);
  ctx.lineTo(3, 3);
  ctx.moveTo(3, -3);
  ctx.lineTo(-3, 3);
  ctx.stroke();
  ctx.restore();
};

// Dark pill with a name in it, centred on cx with its bottom at baseY.
// A golden name gets gold text and a gold border.
const drawNameLabel = (ctx: CanvasRenderingContext2D, cx: number, baseY: number, text: string, golden: boolean) => {
  ctx.font = "bold 10px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  const w = ctx.measureText(text).width;
  const left = cx - w / 2 - 4;
  const top = baseY - 12;
  ctx.fillStyle = "rgba(15,23,42,0.85)";
  ctx.fillRect(left, top, w + 8, 14);
  if (golden) {
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 1;
    ctx.strokeRect(left + 0.5, top + 0.5, w + 7, 13);
  }
  ctx.fillStyle = golden ? GOLD : "#ffffff";
  ctx.fillText(text, cx, baseY);
};

// ============ DIALOGUE BOX ============

interface DialogueBoxProps {
  state: DialogueState;
  playerName: string | null;
  onAdvance: () => void;
  onChoose: (index: number) => void;
}

const DialogueBox = ({ state, playerName, onAdvance, onChoose }: DialogueBoxProps) => {
  const lines = state.extraLines ?? state.npc.dialogue;
  const isLast = state.line >= lines.length - 1;
  const text = lines[state.line].split("{name}").join(playerName ?? "trainer");
  const choice = state.choiceShown ? state.npc.choice : undefined;

  return (
    <div className={styles.dialogue}>
      <div
        onClick={choice ? undefined : onAdvance}
        className={`${styles.dialogueBox} ${choice ? "" : styles.clickable}`}
      >
        <div className={styles.speaker}>
          <div className={styles.speakerDot} style={{ backgroundColor: state.npc.color }} />
          <span className={styles.speakerName}>{state.npc.name}</span>
          <span className={styles.speakerRole}>· {state.npc.role}</span>
        </div>
        <div className={styles.dialogueText}>{text}</div>

        {choice ? (
          <div className={styles.choice}>
            <div className={styles.choiceQuestion}>{choice.question}</div>
            <div className={styles.choiceOptions}>
              {choice.options.map((o, i) => (
                <button key={o.label} onClick={() => onChoose(i)} className={styles.choiceButton}>
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className={styles.continueRow}>
            <span className={styles.continueHint}>
              {isLast && !choiceAvailable(state) ? "▸ close" : "▸ continue"}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export default CodemonGame;
