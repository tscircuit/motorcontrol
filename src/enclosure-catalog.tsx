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
  assembly_step?: string;
  parts: readonly EnclosurePart[];
  sha256: Record<string, string>;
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

export const nema17SingleShellCatalog: EnclosureCatalog = {
  revision: "r2",
  status: "Fit-test draft. Physical fit unverified.",
  board_revision: "1.0.58",
  footprint_mm: [45.3, 45.32],
  mounting_pitch_mm: 31,
  assembly_step: "tscircuit-nema17-single-shell-assembly-r2.step",
  parts: [
    {
      id: "top",
      title: "Outer shell",
      stl: "tscircuit-nema17-single-shell-cover-r2.stl",
      step: "tscircuit-nema17-single-shell-cover-r2.step",
      notes: "M3 head seats sit 10.6 mm above the motor face for 45 mm bolts. Each indicator has a Ø3 mm side hole and a Ø1.5 mm top hole. Print with the flat outer face down.",
      height_mm: 14.15,
    },
    {
      id: "bottom",
      title: "Inset motor-side tray",
      stl: "tscircuit-nema17-single-shell-tray-r1.stl",
      step: "tscircuit-nema17-single-shell-tray-r1.step",
      notes: "The board rests on four sleeves. Two tabs close the slots beneath the USB-C sockets. Print with the motor face down.",
      footprint_mm: [42.3, 43.82],
      height_mm: 4.7,
    },
  ],
  sha256: {
    "tscircuit-nema17-single-shell-assembly-r2.step":
      "472e8d5e09d36124ce2c723e215553686162e9d644c750271104731c54124410",
    "tscircuit-nema17-single-shell-cover-r2.step":
      "cf4d95e0384d4e1cbc2867e48df83f54a03063d29efb40aead443ed659d5fe8f",
    "tscircuit-nema17-single-shell-cover-r2.stl":
      "58cc221e6568f200935eed726f78ff4463d044505421a96db9ae63b677f43065",
    "tscircuit-nema17-single-shell-tray-r1.step":
      "1a824cc217305618ee22fe5143448dd913c053bfda1ea179276b264fc12464c8",
    "tscircuit-nema17-single-shell-tray-r1.stl":
      "ba258fefd2a19011f07280df195acc832279cc8a21dc43df5642821876f61d67",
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
  "nema17-single-shell": nema17SingleShellCatalog,
  "nema17-flat-top-enclosure": nema17FlatTopEnclosureCatalog,
  "nema14-enclosure": nema14EnclosureCatalog,
  "nema23-enclosure": nema23EnclosureCatalog,
};
