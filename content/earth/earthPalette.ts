export const EARTH_BIOME_IDS = {
  OCEAN_DEEP: 0,
  OCEAN_MID: 1,
  OCEAN_SHALLOW: 2,
  GRASS: 3,
  FOREST: 4,
  SAND: 5,
  MOUNTAIN: 6,
  ICE: 7,
  TUNDRA: 8,
} as const;

export const EARTH_PALETTE = {
  oceanDeep: "#0A3F8F",
  oceanMid: "#1565C0",
  oceanLight: "#1FA3E0",
  grass: "#52B33A",
  forest: "#2E8B2E",
  tree: "#2FB52F",
  treeDark: "#1F7A25",
  sand: "#D9B56B",
  mountain: "#8B6B3E",
  earthBrown: "#6F5430",
  ice: "#F4F8FB",
  tundra: "#488B44",
  cloud: "#FFFFFF",
  cloudShadow: "#BFD4EA",
  spaceCardBg: "#030407",
  sunWarm: "#FFF1D6",
  ambientNight: "#1B2A5A",
  rimWarm: "#FFE3AC",
} as const;

export const EARTH_LOD_SPEC = {
  high: {
    starCount: 400,
    rotationSeconds: 45,
    cloudDriftRatio: 1.24,
  },
  mid: {
    starCount: 300,
    rotationSeconds: 45,
    cloudDriftRatio: 1.24,
  },
  low: {
    starCount: 200,
    rotationSeconds: 48,
    cloudDriftRatio: 1.22,
  },
} as const;
