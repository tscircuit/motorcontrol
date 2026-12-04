export type EnclosurePart = {
  id: "top" | "bottom";
  title: string;
  stl: string;
  step: string;
  notes: string;
  height_mm: number;
  footprint_mm?: readonly [number, number];
};
export type EnclosureCatalog<Pitch extends number | readonly [number, number] = number> = {
  revision: string;
  status: string;
  board_revision: string;
  footprint_mm: readonly [number, number];
  mounting_pitch_mm: Pitch;
  print_plate?: string;
  split_face?: typeof splitFace;
  parts: readonly EnclosurePart[];
  sha256: Record<string, string>;
};

const splitPrefix = "tscircuit-nema17-split-face-r4";
export const splitFace = {
  project: `${splitPrefix}.3mf`,
  step: `${splitPrefix}.step`,
  face: `${splitPrefix}-top-face.stl`,
  body: `${splitPrefix}-top-spacer-black.stl`,
  inlay: `${splitPrefix}-top-spacer-white.stl`,
  artwork: `${splitPrefix}-stencil.svg`,
};

export const nema14EnclosureCatalog: EnclosureCatalog = {
  revision: "r5",
  status: "Fit-test draft. Physical fit unverified.",
  board_revision: "2.0.0-dev.11",
  footprint_mm: [35.2, 35.2],
  mounting_pitch_mm: 26,
  parts: [
    {
      id: "top",
      title: "Flat top cover with USB-C braces and WAGO access",
      stl: "tscircuit-nema14-wago-top-r5.stl",
      step: "tscircuit-nema14-wago-top-r5.step",
      notes: "Two flush USB-C plug collars, an open WAGO service bay, and four equal-depth Ø6.4 mm screw pockets.",
      footprint_mm: [38.25, 38.25],
      height_mm: 13.55,
    },
    {
      id: "bottom",
      title: "Bottom housing with WAGO pin relief",
      stl: "tscircuit-nema14-wago-bottom-r2.stl",
      step: "tscircuit-nema14-wago-bottom-r2.step",
      notes: "3.5 mm deep WAGO pin pocket, Ø22.6 mm center opening and four Ø6.2 mm bolt holes.",
      height_mm: 5.8,
    },
  ],
  sha256: {
    "tscircuit-nema14-wago-top-r5.stl":
      "3950c5d4227e44804184e94f950704d8606c70066107f683888878314438802e",
    "tscircuit-nema14-wago-top-r5.step":
      "03d5baff10a21c012a499a93d5640c7e734364ec5212f56bac673b013d8d7d62",
    "tscircuit-nema14-wago-bottom-r2.stl":
      "a61e4fd7f3ef5ec6872272e5f3ea574f24e3ee1ea56e8f4b2e931b54b140b04e",
    "tscircuit-nema14-wago-bottom-r2.step":
      "b614225fbcb16744b877e7127d93c58fa728f5d8ecd4a517f19d880e5160751f",
  },
};

// Exports from mechanical/nema17-flat-top-enclosure/build-cad.py (CadQuery).
export const nema17FlatTopEnclosureCatalog: EnclosureCatalog = {
  revision: "r2",
  status: "Fit-test draft. Physical fit unverified.",
  board_revision: "1.0.58",
  footprint_mm: [45.3, 45.32],
  mounting_pitch_mm: 31,
  split_face: splitFace,
  parts: [
    {
      id: "top",
      title: "Flat-top cover with LED openings",
      stl: "tscircuit-nema17-flat-top-cover-r2.stl",
      step: "tscircuit-nema17-flat-top-cover-r2.step",
      notes:
        "One flat top face with four recessed M3 pockets. Each LED has a Ø1.5 mm hole above it and a 4 × 2.4 mm notch in the side wall beside it. USB-C and JST openings are in the other side walls.",
      height_mm: 7.3,
    },
    {
      id: "bottom",
      title: "Spacer tray",
      stl: "tscircuit-nema17-flat-top-spacer-r1.stl",
      step: "tscircuit-nema17-flat-top-spacer-r1.step",
      notes:
        "Holds the PCB 3.4 mm off the motor and walls in its back face and edges. Ø22.6 mm center opening.",
      height_mm: 4.9,
    },
  ],
  sha256: {
    "tscircuit-nema17-split-face-r4-stencil.svg":
      "99f0decdec5ed4dfce7f814436c8fc552a2ef125430a56c879a50f66b5ea2abe",
    "tscircuit-nema17-split-face-r4-top-face.stl":
      "328d25471b46a88a4dc58117230063b6c4906c89dd98d3462f7ef73af09cac93",
    "tscircuit-nema17-split-face-r4-top-spacer-black.stl":
      "ca0c44689d9338cf726f6c1c4cfa9a79c397b51a8ad409512cd72952a3e7990b",
    "tscircuit-nema17-split-face-r4-top-spacer-white.stl":
      "cfe0b4dffa737cde654cd6135ce293c5fabf355d1622e169efed22537c02aaa3",
    "tscircuit-nema17-split-face-r4.3mf":
      "12c4ef41ddf924da01a90ab551b5de59a1f44b5e0662b47bd72d594826cef179",
    "tscircuit-nema17-split-face-r4.step":
      "d938bccb1a56851d8cb6f01a189b38f980cc53af3a1d9f0a8afd883167723159",
    "tscircuit-nema17-flat-top-cover-r2.stl":
      "9b7d5012a736aa4b6d6d018c97d63d4549ba569ddbc59a35b37cc2ddc9bfee86",
    "tscircuit-nema17-flat-top-cover-r2.step":
      "ec438c59fa6292044c7be91bae073b6af48580417b1af482bec8c72502333af2",
    "tscircuit-nema17-flat-top-spacer-r1.stl":
      "4f6b705398dc0cf50fad03dd77048b52820633001bafeeec190b53974fb1e0ee",
    "tscircuit-nema17-flat-top-spacer-r1.step":
      "a5e3282ee78432dd11913d1e70bc326a7a67d122f5e8eb3542345a1a75fc5cae",
  },
};

export const nema23EnclosureCatalog: EnclosureCatalog<readonly [number, number]> = {
  revision: "r2",
  status: "Fit-test draft. Physical fit unverified.",
  board_revision: "1.4.27",
  footprint_mm: [60.2, 60.2],
  mounting_pitch_mm: [50, 32],
  print_plate: "tscircuit-nema23-wago-print-plate-r2.3mf",
  parts: [
    {
      id: "top",
      title: "Flat cover",
      stl: "tscircuit-nema23-wago-cover-r2.stl",
      step: "tscircuit-nema23-wago-cover-r2.step",
      notes: "Open spring-clamp bay, two USB-C openings and recessed M3 screw seats. Print with the flat outer face down.",
      height_mm: 17.3,
    },
    {
      id: "bottom",
      title: "Motor-side tray",
      stl: "tscircuit-nema23-wago-tray-r1.stl",
      step: "tscircuit-nema23-wago-tray-r1.step",
      notes: "Supports the PCB 8 mm above the motor, with space for solder tails and a Ø24 mm center opening. Print with the motor face down.",
      height_mm: 9.5,
    },
  ],
  sha256: {
    "tscircuit-nema23-wago-cover-r2.stl":
      "f30ced0607fa390150cab559cd6d6ab913512c5bb8e378dd7d8ee571772202ac",
    "tscircuit-nema23-wago-cover-r2.step":
      "6f5de8f4bdd8ba1b9551b7f1538119207978874cb985420ba524de497593bd20",
    "tscircuit-nema23-wago-tray-r1.stl":
      "d94f34e833e2bd064a55481f3df7c094bc84efc194300ac4f0d1670a957ef087",
    "tscircuit-nema23-wago-tray-r1.step":
      "61406320e76bb4ec8840bb4f8c7c78f5d2a8ddcfef2df2f264091a26ee5e9fa5",
    "tscircuit-nema23-wago-print-plate-r2.3mf":
      "b1e4d6802eb03354716ef0347599c969a02cd455e456da13c34032d1c0d8e14e",
  },
};

export const enclosureCatalogs = {
  "nema17-flat-top-enclosure": nema17FlatTopEnclosureCatalog,
  "nema14-enclosure": nema14EnclosureCatalog,
  "nema23-enclosure": nema23EnclosureCatalog,
};
