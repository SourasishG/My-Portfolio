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
  oceanDeep: "#0B469E",
  oceanMid: "#1570CC",
  oceanLight: "#22AEE8",
  grass: "#5CBF3F",
  forest: "#2E8F2E",
  tree: "#38BD38",
  treeDark: "#248728",
  sand: "#D7B26E",
  mountain: "#8C6E45",
  earthBrown: "#7C6440",
  ice: "#F7FAFD",
  tundra: "#4A9145",
  cloud: "#FFFFFF",
  cloudShadow: "#BFD4EA",
  spaceCardBg: "#030407",
  sunWarm: "#FFF2D9",
  ambientNight: "#284B94",
  rimWarm: "#FFF3CC",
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
