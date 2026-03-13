import type { Learnset } from "@pkmn/data";
import { gens, toID } from "./pkmn";

const cache: Map<string, Learnset> = new Map();
let loaded = false;

export async function preloadLearnsets(genNum = 9) {
  if (loaded) return;
  const gen = gens.get(genNum);

  for (const species of gen.species) {
    if (!species.exists || species.num <= 0) continue;
    const learnset = await gen.learnsets.get(species.name);
    if (learnset) cache.set(species.id, learnset);
  }
  loaded = true;
}

export async function getLearnset(
  speciesName: string,
  genNum = 9,
): Promise<Learnset | undefined> {
  const id = toID(speciesName);
  if (cache.has(id)) {
    return cache.get(id);
  }

  // Try the target generation first, then fall back to earlier generations
  // This handles Pokemon not in Gen 9 games (like Kakuna)
  for (let g = genNum; g >= 1; g--) {
    const gen = gens.get(g);
    const learnset = await gen.learnsets.get(speciesName);
    if (learnset?.learnset && Object.keys(learnset.learnset).length > 0) {
      cache.set(id, learnset);
      return learnset;
    }
  }

  return undefined;
}

export function canLearn(
  learnset: Learnset | undefined,
  moveName: string,
): boolean {
  if (!learnset?.learnset) return false;
  return learnset.learnset[toID(moveName)] !== undefined;
}

export function getLearnableMoves(learnset: Learnset | undefined): string[] {
  if (!learnset?.learnset) return [];
  return Object.keys(learnset.learnset);
}

export type LearnMethod = "level-up" | "machine" | "egg" | "tutor" | "other";

export interface PokemonMove {
  name: string;
  type: string;
  power: number | null;
  accuracy: number | null;
  pp: number;
  basePower: number;
  category: string;
  learnMethod: LearnMethod;
  levelLearnedAt: number;
  description: string;
  priority: number;
  target: string;
  generation: number;
}

function parseLearnMethod(source: string): {
  method: LearnMethod;
  level: number;
  gen: number;
} {
  const genChar = source[0];
  const methodChar = source[1];
  const rest = source.slice(2);
  const gen = Number.parseInt(genChar, 10) || 0;

  switch (methodChar) {
    case "L":
      return { method: "level-up", level: Number.parseInt(rest, 10) || 0, gen };
    case "M":
      return { method: "machine", level: 0, gen };
    case "E":
      return { method: "egg", level: 0, gen };
    case "T":
      return { method: "tutor", level: 0, gen };
    default:
      return { method: "other", level: 0, gen };
  }
}

export async function getPokemonMoves(
  speciesName: string,
  _genNum = 9,
): Promise<PokemonMove[]> {
  const moves: PokemonMove[] = [];

  // Query each generation's learnset independently to get complete data.
  // A single gen's learnset doesn't include full historical data for older gens.
  for (let g = 1; g <= 9; g++) {
    const gen = gens.get(g);

    // Check if this species exists in this generation
    const species = gen.species.get(speciesName);
    if (!species || !species.exists) continue;

    const learnset = await gen.learnsets.get(speciesName);
    if (!learnset?.learnset) continue;

    for (const [moveId, sources] of Object.entries(learnset.learnset)) {
      const move = gen.moves.get(moveId);
      if (!move || !move.exists) continue;

      // The learnset for gen G includes all moves learnable in gen G,
      // but sources may reference older gens (e.g., a Gen 1 move carried forward).
      // Prefer a source from this exact gen, fall back to the most recent older source.
      let bestSource: string | null = null;
      let bestSourceGen = 0;

      for (const s of sources) {
        const sourceGen = Number.parseInt(s[0], 10);
        if (Number.isNaN(sourceGen) || sourceGen > g) continue;
        if (sourceGen > bestSourceGen) {
          bestSourceGen = sourceGen;
          bestSource = s;
        } else if (sourceGen === bestSourceGen) {
          // Take the latest source within the same gen
          bestSource = s;
        }
      }

      if (!bestSource) continue;

      const { method, level } = parseLearnMethod(bestSource);

      moves.push({
        name: move.name,
        type: move.type,
        power: move.basePower || null,
        accuracy: move.accuracy === true ? null : move.accuracy,
        pp: move.pp,
        basePower: move.basePower,
        category: move.category,
        learnMethod: method,
        levelLearnedAt: level,
        description: move.shortDesc || move.desc || "",
        priority: move.priority,
        target: move.target,
        generation: g,
      });
    }
  }

  return moves;
}
