// Species, wild encounters, battle rules, levelling and team management.

export type CodemonType =
  | "electric"
  | "fire"
  | "water"
  | "grass"
  | "rock"
  | "flying"
  | "tech"
  | "legendary";

export interface CodemonSpecies {
  id: string;
  name: string;
  type: CodemonType;
  primary: string;
  secondary: string;
  shape: "blob" | "bug" | "sparky" | "aqua" | "brick" | "leaf" | "goose" | "codey";
  isLegendary?: boolean;
  // Only obtainable as a gift, so it can't grow by stacking duplicates.
  // Instead it gains a level after every win, even without fighting.
  giftOnly?: boolean;
}

export interface Codemon {
  species: CodemonSpecies;
  level: number;
  uid: string;
}

export const SPECIES: Record<string, CodemonSpecies> = {
  // Gifts
  honkling: {
    id: "honkling",
    name: "Honkling",
    type: "flying",
    primary: "#8a7a66",
    secondary: "#1a1a1a",
    shape: "goose",
    giftOnly: true,
  },
  codey: {
    id: "codey",
    name: "Codey",
    type: "water",
    primary: "#5aaff5",
    secondary: "#26285e",
    shape: "codey",
    giftOnly: true,
  },

  // Wild
  codeling: { id: "codeling", name: "Codeling", type: "tech", primary: "#38bdf8", secondary: "#0369a1", shape: "blob" },
  leafling: { id: "leafling", name: "Leafling", type: "grass", primary: "#4ade80", secondary: "#166534", shape: "leaf" },
  emberling: { id: "emberling", name: "Emberling", type: "fire", primary: "#fb923c", secondary: "#9a3412", shape: "blob" },
  aquapaw: { id: "aquapaw", name: "Aquapaw", type: "water", primary: "#60a5fa", secondary: "#1e40af", shape: "aqua" },
  sparkbee: { id: "sparkbee", name: "Sparkbee", type: "electric", primary: "#fde047", secondary: "#713f12", shape: "sparky" },
  weedie: { id: "weedie", name: "Weedie", type: "grass", primary: "#84cc16", secondary: "#365314", shape: "leaf" },
  skyling: { id: "skyling", name: "Skyling", type: "flying", primary: "#a5f3fc", secondary: "#0e7490", shape: "bug" },
  rockjaw: { id: "rockjaw", name: "Rockjaw", type: "rock", primary: "#a8a29e", secondary: "#44403c", shape: "brick" },

  // Legendary
  compileon: {
    id: "compileon",
    name: "Compileon",
    type: "legendary",
    primary: "#fde047",
    secondary: "#78350f",
    shape: "sparky",
    isLegendary: true,
  },
};

const WILD_POOL = ["leafling", "emberling", "aquapaw", "sparkbee", "weedie", "codeling", "skyling", "rockjaw"];
const LEGENDARY_ID = "compileon";
const LEGENDARY_CHANCE = 1 / 30;
const LEGENDARY_MIN_LEVEL = 25;
const LEGENDARY_MAX_LEVEL = 34;

const randomInt = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));

let uidCounter = 1;
export const makeCodemon = (speciesId: string, level = randomInt(1, 10)): Codemon => {
  const species = SPECIES[speciesId];
  return { species, level, uid: `${species.id}-${uidCounter++}` };
};

export const rollWildEncounter = (): Codemon => {
  if (Math.random() < LEGENDARY_CHANCE) {
    return makeCodemon(LEGENDARY_ID, randomInt(LEGENDARY_MIN_LEVEL, LEGENDARY_MAX_LEVEL));
  }
  return makeCodemon(WILD_POOL[Math.floor(Math.random() * WILD_POOL.length)]);
};

// ============ BATTLES ============
// Each matchup compares effective level: level plus a bonus if your type beats
// theirs. Higher effective level wins, and ties go to the player.

const STRONG_AGAINST: Record<CodemonType, CodemonType[]> = {
  fire: ["grass"],
  water: ["fire", "rock"],
  grass: ["water", "rock"],
  rock: ["fire", "flying"],
  flying: ["grass"],
  electric: ["water", "flying"],
  tech: [],
  legendary: ["electric", "fire", "water", "grass", "rock", "flying", "tech"],
};

const TYPE_BONUS = 5;
const LEGENDARY_BONUS = 7;

const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export interface BattleOutcome {
  outcome: "win" | "lose";
  explanation: string; // why a type advantage applied, empty if none did
}

export const resolveBattle = (yours: Codemon, theirs: Codemon): BattleOutcome => {
  const yourType = yours.species.type;
  const theirType = theirs.species.type;
  let yourBonus = 0;
  let theirBonus = 0;
  let explanation = "";

  if (STRONG_AGAINST[yourType].includes(theirType)) {
    yourBonus = yourType === "legendary" ? LEGENDARY_BONUS : TYPE_BONUS;
    explanation =
      yourType === "legendary"
        ? `${yours.species.name} is a legendary. Its power overwhelms ${theirs.species.name}.`
        : `${capitalize(yourType)} is strong against ${capitalize(theirType)}. ${yours.species.name} hits harder!`;
  } else if (STRONG_AGAINST[theirType].includes(yourType)) {
    theirBonus = theirType === "legendary" ? LEGENDARY_BONUS : TYPE_BONUS;
    explanation =
      theirType === "legendary"
        ? `${theirs.species.name} is a legendary. It'll take everything to bring it down.`
        : `${capitalize(theirType)} is strong against ${capitalize(yourType)}. ${yours.species.name} struggles!`;
  }

  const outcome = yours.level + yourBonus >= theirs.level + theirBonus ? "win" : "lose";
  return { outcome, explanation };
};

// ============ LEVELLING ============

export const MAX_LEVEL = 99;
const LEVEL_UP_CHANCE = 1 / 4;

// After a win, every Codemon that fought rolls once to gain a level, and
// every gift Codemon on the team gains one. Returns the ones that level up.
// `random` can be swapped out in tests.
export const rollLevelUps = (team: Codemon[], fought: Codemon[], random: () => number = Math.random): Codemon[] => {
  const foughtUids = new Set(fought.map((p) => p.uid));
  return team.filter(
    (p) =>
      p.level < MAX_LEVEL &&
      (p.species.giftOnly || (foughtUids.has(p.uid) && random() < LEVEL_UP_CHANCE))
  );
};

// Catching a species you already have adds its level to the one on your team.
export const addToTeam = (team: Codemon[], caught: Codemon): Codemon[] => {
  const existing = team.findIndex((p) => p.species.id === caught.species.id);
  if (existing === -1) return [...team, caught];
  return team.map((p, i) =>
    i === existing ? { ...p, level: Math.min(MAX_LEVEL, p.level + caught.level) } : p
  );
};

export const hasLegendary = (team: Codemon[]): boolean => team.some((p) => p.species.isLegendary);
