export type EnclosurePart = {
  id: "top" | "press-fit" | "bottom" | "plain" | "grid" | "plain-2mm" | "grid-2mm";
  title: string;
  stl: string;
  step?: string;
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

// Base STL and STEP exports from mechanical/nema17-flat-top-enclosure/build-cad.py.
export const nema17SingleShellCatalog: EnclosureCatalog = {
  revision: "r5",
  status: "Fit-test draft. Physical fit unverified.",
  board_revision: "1.0.58",
  footprint_mm: [45.3, 46.32],
  mounting_pitch_mm: 31,
  assembly_step: "tscircuit-nema17-single-shell-assembly-r5.step",
  print_plate: "NEMA17-R5-Two-color-H2S-0.8mm-PLA.3mf",
  parts: [
    {
      id: "top",
      title: "R5 cover for a recessed M2 light pipe",
      stl: "tscircuit-nema17-single-shell-cover-r5.stl",
      step: "tscircuit-nema17-single-shell-cover-r5.step",
      notes: "Use a clear M2 × 6 mm pan head up to Ø4 × 1.6 mm. The Ø4.6 × 1.9 mm recess leads to a Ø1.8 mm pilot. An 8 mm screw would hit the LED. Print flat face down.",
      height_mm: 14.15,
    },
    {
      id: "press-fit",
      title: "R5 cover for a flush press-fit lens",
      stl: "r5-press-fit.stl",
      step: "r5-press-fit.step",
      notes: "Use a Bivar PLPC2-8MM. Check the Ø2 mm hole and 0.2 mm deep, 60° countersink on the fit test before pressing the lens flush. Print flat face down.",
      height_mm: 14.15,
    },
    {
      id: "bottom",
      title: "Low motor-side spacer",
      stl: "tscircuit-nema17-single-shell-tray-r3.stl",
      step: "tscircuit-nema17-single-shell-tray-r3.step",
      notes: "The four sleeves support the underside of the PCB. Fits the r4 and r5 covers. Print with the motor face down.",
      footprint_mm: [42.3, 42.32],
      height_mm: 3.4,
    },
  ],
  sha256: {
    "NEMA17-R5-Two-color-H2S-0.8mm-PLA.3mf":
      "546518d8c489e328e94e3935a7da3a15d7162385621c7d9277333c47645248f0",
    "r5-fit-test.stl":
      "346077303d452b06d8431a14ec3ca58ff0fc7b6c06dfd3505a5f027910c57a87",
    "r5-press-fit.step":
      "ee7f052dee996a2f398f92637e010396eff95588261af1c0e6460f17459f2c89",
    "r5-press-fit.stl":
      "826f25f9724252001e1ab4f027eb9e6dd2973e9f73bef21a6ae12207a1112582",
    "tscircuit-nema17-single-shell-assembly-r5.step":
      "f81500e6b2e1046714843f62fb46c855e50262b672aa193ed3afa27d94318b10",
    "tscircuit-nema17-single-shell-cover-r5.step":
      "834e3715f87d52815728f75eb0e37f300325323e04479eb9ab7d83a59f0ea315",
    "tscircuit-nema17-single-shell-cover-r5.stl":
      "9235164faa3a85e88a34f0ed103004f5ab96467f7f0d47ff614150b80aeed203",
    "tscircuit-nema17-single-shell-tray-r3.step":
      "e1dacb5cfcc4d180d911430609f039db74b15b1f531734609f46874ad8ca58d1",
    "tscircuit-nema17-single-shell-tray-r3.stl":
      "129372d442c9592d9a75687f94c1b310e1f7516c1fee4ae407b0bb5a90c71f94",
  },
};

export const nema17Variant2Catalog: EnclosureCatalog = {
  revision: "r1",
  status: "Fit-test draft. Physical fit unverified.",
  board_revision: "0.6.3",
  footprint_mm: [42, 42],
  mounting_pitch_mm: 31,
  parts: [
    {
      id: "plain-2mm",
      title: "Variant 2 cover with 2 mm roof",
      stl: "NEMA17-variant-2-2mm-roof.stl",
      step: "NEMA17-variant-2-2mm-roof.step",
      notes: "The rim sits 0.25 mm above the PCB with cutouts for the connectors, buzzer and power components. Print flat roof down.",
      height_mm: 10.2,
    },
  ],
  sha256: {
    "NEMA17-variant-2-2mm-roof.stl":
      "4832ccebaade9794d0495fd370547bb26e4deccc1070d4bfbf4d2d3a575e41ec",
    "NEMA17-variant-2-2mm-roof.step":
      "b4fd29434d40e2cb593a130561d191b22a62447c43258fff1f8cf8c6936d9602",
  },
};

export const nema17ThinRoofCatalog: EnclosureCatalog = {
  revision: "r2",
  status: "Fit-test draft. Physical fit unverified.",
  board_revision: "1.0.58",
  footprint_mm: [42, 42],
  mounting_pitch_mm: 31,
  parts: [
    {
      id: "plain",
      title: "Plain cover with 0.54 mm roof",
      stl: "NEMA17-PCB-chamfer-0.54mm-roof-plain.stl",
      step: "NEMA17-PCB-chamfer-0.54mm-roof-plain.step",
      notes: "Smooth underside.",
      height_mm: 9.3,
    },
    {
      id: "grid",
      title: "Grid-reinforced cover with 0.54 mm roof",
      stl: "NEMA17-PCB-chamfer-0.54mm-roof-grid.stl",
      step: "NEMA17-PCB-chamfer-0.54mm-roof-grid.step",
      notes: "Diagonal ribs are 0.60 mm wide and 2.16 mm deep, with 8 mm square openings.",
      height_mm: 9.3,
    },
    {
      id: "plain-2mm",
      title: "Plain cover with 2 mm roof",
      stl: "NEMA17-PCB-chamfer-2.00mm-roof-plain.stl",
      step: "NEMA17-PCB-chamfer-2.00mm-roof-plain.step",
      notes: "Smooth underside.",
      height_mm: 9.3,
    },
  ],
  sha256: {
    "NEMA17-PCB-chamfer-0.54mm-roof-plain.stl":
      "99938ba5f92fd8e77912ac8d7dc52e7fc86c2aba19ffddb2cd41023787a690af",
    "NEMA17-PCB-chamfer-0.54mm-roof-plain.step":
      "56fc2839957d35b555c931b29c239ec126801a00f3683af70e3448719c8195b0",
    "NEMA17-PCB-chamfer-0.54mm-roof-grid.stl":
      "89b9e5c94df11c803225e5bbc50f5b671041cb7cde2f837f469b406b06adc7ba",
    "NEMA17-PCB-chamfer-0.54mm-roof-grid.step":
      "25b455108bec031e10e345d83ae7d3c0ebde272f9f0f7f6254e6920378c8d6e3",
    "NEMA17-PCB-chamfer-2.00mm-roof-plain.stl":
      "cc57591d6e35b212cc840678fa0ce4b6bc610d74269fb93d87133775ed8f585b",
    "NEMA17-PCB-chamfer-2.00mm-roof-plain.step":
      "0d0099facd90af70a211c2259a6ca0a2163756c039be409882284f7af215b4b5",
  },
};

export const nema23RevSCatalog: EnclosureCatalog<readonly [number, number]> = {
  revision: "r4",
  status: "Fit-test draft. Physical fit unverified.",
  board_revision: "1.5.0",
  footprint_mm: [60.2, 60.45],
  mounting_pitch_mm: [50, 32],
  print_plate: "tscircuit-nema23-rev-s-print-plate.3mf",
  parts: [
    {
      id: "plain-2mm",
      title: "Plain cover with 2 mm roof",
      stl: "tscircuit-nema23-rev-s-plain.stl",
      step: "tscircuit-nema23-rev-s-plain.step",
      notes: "Smooth underside with 2 mm above the modeled capacitor. Print flat roof down.",
      height_mm: 29.8,
    },
    {
      id: "grid-2mm",
      title: "Grid-reinforced cover with 2 mm roof",
      stl: "tscircuit-nema23-rev-s-grid.stl",
      step: "tscircuit-nema23-rev-s-grid.step",
      notes: "Diagonal ribs leave 1.3 mm above the modeled capacitor. Print flat roof down.",
      height_mm: 29.8,
    },
    {
      id: "bottom",
      title: "Inset motor-side spacer",
      stl: "tscircuit-nema23-rev-s-spacer.stl",
      step: "tscircuit-nema23-rev-s-spacer.step",
      notes: "Fits either Rev S cover. Print motor face down.",
      footprint_mm: [55.8, 55.8],
      height_mm: 8,
    },
  ],
  sha256: {
    "tscircuit-nema23-rev-s-grid.step":
      "b467f099eb90cf99eb7b761295e4557180dd8a4c0e7aca6e1bf32caf3eca6dbd",
    "tscircuit-nema23-rev-s-grid.stl":
      "9fd1227468a40fe7079328b039e578c515cb1971f4a5a6025b5251c4e7a6f726",
    "tscircuit-nema23-rev-s-plain.step":
      "05ff5678cbe983645c44e3dfac8e2e6b908765e59f0137ccfbf0d8a45e350e55",
    "tscircuit-nema23-rev-s-plain.stl":
      "a6bae5cbc83602fc8e61bbe8ac8b769295619f3bf1f07b48758566f13b6ee360",
    "tscircuit-nema23-rev-s-print-plate.3mf":
      "18cf72c82fce5845bc508a42d60cacb7ca1fb9d5eb4ad1685dc1bf61a6e5c48a",
    "tscircuit-nema23-rev-s-spacer.step":
      "a3b9e1d6193dc544999be4283afd3ae462e59d5b2b3487a9dc4978ad766cf8e0",
    "tscircuit-nema23-rev-s-spacer.stl":
      "c6c62650a4cdb8c8253db7205431e1d0e818907360c072fabf09e2ae2ad44ce3",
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
  "nema17-thin-roof": nema17ThinRoofCatalog,
  "nema17-variant-2": nema17Variant2Catalog,
  "nema14-enclosure": nema14EnclosureCatalog,
  "nema23-rev-s": nema23RevSCatalog,
  "nema23-enclosure": nema23EnclosureCatalog,
};
