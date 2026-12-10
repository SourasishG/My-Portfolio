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
  oceanDeep: "#0D48A1",
  oceanMid: "#1466C2",
  oceanLight: "#1E98D8",
  grass: "#59BE3D",
  forest: "#2C8E2C",
  tree: "#38BD38",
  treeDark: "#248728",
  sand: "#DDB673",
  mountain: "#8C6E45",
  earthBrown: "#7C6440",
  ice: "#F7FAFD",
  tundra: "#4A9145",
  cloud: "#FFFFFF",
  cloudShadow: "#BFD4EA",
  spaceCardBg: "#030407",
  sunWarm: "#FFF2D9",
  ambientNight: "#24478F",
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
