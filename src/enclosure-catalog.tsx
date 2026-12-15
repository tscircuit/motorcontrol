export type EnclosurePart = {
  id: "top" | "bottom" | "plain" | "grid" | "plain-2mm" | "grid-2mm"
    | "top-clearance" | "bottom-20mm" | "bottom-20.15mm" | "gauge";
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
  additional_print_plates?: readonly { title: string; file: string }[];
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
export const nema17SingleShellCatalog: EnclosureCatalog = {
  revision: "r5",
  status: "Fit-test draft. Physical fit unverified.",
  board_revision: "1.0.58",
  footprint_mm: [45.3, 46.32],
  mounting_pitch_mm: 31,
  assembly_step: "tscircuit-nema17-single-shell-assembly-r5.step",
  parts: [
    {
      id: "top",
      title: "Cover with enclosed USB-C openings",
      stl: "tscircuit-nema17-single-shell-cover-r5.stl",
      step: "tscircuit-nema17-single-shell-cover-r5.step",
      notes: "The four M3 pockets have chamfered openings. Their flat seats sit 10.6 mm above the motor face for 45 mm bolts. Each indicator has a Ø3 mm side hole and a Ø1.5 mm top hole. Print with the flat outer face down.",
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
    "tscircuit-nema17-single-shell-assembly-r5.step":
      "79d40c787b00158bd6842f146bdd35d24fd70745922e14ebaa6136be0247287e",
    "tscircuit-nema17-single-shell-cover-r5.step":
      "8404c0408c960723581caaa853bc36f6367b13d951e70c22c307ed6387e22d22",
    "tscircuit-nema17-single-shell-cover-r5.stl":
      "3d357a910a1d7a07aff4e54ab6e860ae319ca19de256adb93c3b688eed18c754",
    "tscircuit-nema17-single-shell-tray-r3.step":
      "e1dacb5cfcc4d180d911430609f039db74b15b1f531734609f46874ad8ca58d1",
    "tscircuit-nema17-single-shell-tray-r3.stl":
      "129372d442c9592d9a75687f94c1b310e1f7516c1fee4ae407b0bb5a90c71f94",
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
      notes: "Smooth underside.",
      height_mm: 9.3,
    },
    {
      id: "grid",
      title: "Grid-reinforced cover with 0.54 mm roof",
      stl: "NEMA17-PCB-chamfer-0.54mm-roof-grid.stl",
      notes: "Diagonal ribs are 0.60 mm wide and 2.16 mm deep, with 8 mm square openings.",
      height_mm: 9.3,
    },
    {
      id: "plain-2mm",
      title: "Plain cover with 2 mm roof",
      stl: "NEMA17-PCB-chamfer-2.00mm-roof-plain.stl",
      notes: "Smooth underside.",
      height_mm: 9.3,
    },
    {
      id: "grid-2mm",
      title: "Grid-reinforced cover with 2 mm roof",
      stl: "NEMA17-PCB-chamfer-2.00mm-roof-grid.stl",
      notes: "Diagonal ribs are 0.60 mm wide and 0.70 mm deep, with 8 mm square openings.",
      height_mm: 9.3,
    },
  ],
  sha256: {
    "NEMA17-PCB-chamfer-0.54mm-roof-plain.stl":
      "99938ba5f92fd8e77912ac8d7dc52e7fc86c2aba19ffddb2cd41023787a690af",
    "NEMA17-PCB-chamfer-0.54mm-roof-grid.stl":
      "89b9e5c94df11c803225e5bbc50f5b671041cb7cde2f837f469b406b06adc7ba",
    "NEMA17-PCB-chamfer-2.00mm-roof-plain.stl":
      "cc57591d6e35b212cc840678fa0ce4b6bc610d74269fb93d87133775ed8f585b",
    "NEMA17-PCB-chamfer-2.00mm-roof-grid.stl":
      "42ed0e59f9ba5cebd8d53511c0392163e6379e53b9d14b582795de926b11ff15",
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

export const nema8EnclosureCatalog: EnclosureCatalog = {
  revision: "r8",
  status: "Fit-test draft. Physical fit unverified.",
  board_revision: "1.0.62",
  footprint_mm: [23, 23],
  mounting_pitch_mm: 15.4,
  print_plate: "nema8-print-plate-r8.3mf",
  additional_print_plates: [
    {
      title: "Cover and 20.00 mm carrier",
      file: "nema8-print-plate-20.00mm-r8.3mf",
    },
    {
      title: "Cover and 20.15 mm carrier",
      file: "nema8-print-plate-20.15mm-r8.3mf",
    },
  ],
  assembly_step: "nema8-enclosure-assembly-r8.step",
  parts: [
    {
      id: "top",
      title: "Flat cover · flush USB mouths",
      stl: "nema8-cover-r8.stl",
      step: "nema8-cover-r8.step",
      notes: "Solid roof over the RGB LED. Check that your actual USB plugs seat fully.",
      height_mm: 11.51,
    },
    {
      id: "top-clearance",
      title: "Flat cover · extra USB clearance",
      stl: "nema8-cover-clearance-r8.stl",
      step: "nema8-cover-clearance-r8.step",
      notes: "Same flat outline, 0.66 mm lower. USB shells project 0.66 mm above the face.",
      height_mm: 10.85,
    },
    {
      id: "bottom",
      title: "Carrier · 20.30 mm motor",
      stl: "nema8-carrier-r8.stl",
      step: "nema8-carrier-r8.step",
      notes: "Measure the motor across the two grip faces. Nominal 0.12 mm deflection per side.",
      height_mm: 8.0,
    },
    {
      id: "bottom-20mm",
      title: "Carrier · 20.00 mm motor",
      stl: "nema8-carrier-20.00mm-r8.stl",
      step: "nema8-carrier-20.00mm-r8.step",
      notes: "For a measured 20.00 mm rear housing. Uses the same cover and screws.",
      height_mm: 8.0,
    },
    {
      id: "bottom-20.15mm",
      title: "Carrier · 20.15 mm motor",
      stl: "nema8-carrier-20.15mm-r8.stl",
      step: "nema8-carrier-20.15mm-r8.step",
      notes: "For a measured 20.15 mm rear housing. Uses the same cover and screws.",
      height_mm: 8.0,
    },
    {
      id: "gauge",
      title: "USB and insert fit gauge",
      stl: "nema8-fit-coupon-r8.stl",
      step: "nema8-fit-coupon-r8.step",
      notes: "Check both USB plugs on the unpowered board before printing the lid. Includes four insert and screw pilot sizes.",
      height_mm: 7.46,
      footprint_mm: [19.6, 21.349746],
    },
  ],
  sha256: {
    "nema8-carrier-20.00mm-r8.step": "0e3192e6fffb77fc6bf9c2c1d5d13acc01bf5c9de9ffefe49c1c929b7b6f4d94",
    "nema8-carrier-20.00mm-r8.stl": "9e5299679043069b7709cc474f5a1e0ed59b3b3336c77cba9249b820874c4bc1",
    "nema8-carrier-20.15mm-r8.step": "e8506efebfafeeabf68c5dfb12892b3f0226be123f63ce19aa0a6161b964715f",
    "nema8-carrier-20.15mm-r8.stl": "70ee1e43164170665fca81d90345c51c1fda0e406e34e454ea347d4d02293e54",
    "nema8-carrier-r8.step": "dd2543fe6a76d04241f8b90fc739c9c5c94bbbcde43c1c74a481b5f032026203",
    "nema8-carrier-r8.stl": "9b295beb8f1340041af42d58aabbf073312c1d54f43dcc4fa020aada7aeef46a",
    "nema8-cover-clearance-r8.step": "986aafa78b8eb73e4c1e6bd87263d2a500f94ecfc82b427e46f59dca081d2c08",
    "nema8-cover-clearance-r8.stl": "1d0b07823292794bf79498895c48cbdd2ec4e55b0ddb2a15e642bc1c052a43bd",
    "nema8-cover-r8.step": "3c3dfa2f2e8dc2fd2f02577226ea8653c2caf4a3ede441dbc045345bc383b393",
    "nema8-cover-r8.stl": "69894ba3fcc24c57ce0c8307b28b2473e9436719d718c1ca2f9cd5601da34d00",
    "nema8-enclosure-assembly-r8.step": "3bcb95664cb470a4dea1b8441ccdcf5586e89ed8c3165c7d20ee22bbd21bce64",
    "nema8-fit-coupon-r8.step": "3b3c5848cdff5a2618733f2e72a1352a45089edce30c21d408d85408046ee73b",
    "nema8-fit-coupon-r8.stl": "48d73e87162c78c4424dfc4277904647cecab2bcdfa5902dd623d41de2a6a8f0",
    "nema8-print-plate-20.00mm-r8.3mf": "34c9a0bf715f89d94b2b39869e6914b5171c78a5061b4afcee45fbbc2008d850",
    "nema8-print-plate-20.15mm-r8.3mf": "8b961b4f0bd6f827eb7781ffd886798c5e501fa6c28c53a731f2b282e46c45ba",
    "nema8-print-plate-r8.3mf": "fddd430b6dacdbd8d8e4275b123779885c127b45184f6725dc51a92f689f85c2",
  },
};

export const enclosureCatalogs = {
  "nema8-enclosure": nema8EnclosureCatalog,
  "nema17-single-shell": nema17SingleShellCatalog,
  "nema17-thin-roof": nema17ThinRoofCatalog,
  "nema14-enclosure": nema14EnclosureCatalog,
  "nema23-enclosure": nema23EnclosureCatalog,
};
