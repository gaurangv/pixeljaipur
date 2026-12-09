/**
 * The single source of scene colours for PixelJaipur.
 * Every colour in the 3D scene must come from here — no inline hex elsewhere.
 * Values are a first pass; tune them against docs/refs/ and log changes in docs/DECISIONS.md.
 */

export const palette = {
  // Walls and stone
  terracotta: 0xd98a6c, // the "pink" of the Pink City (really a terracotta wash)
  terracottaShade: 0xb5684f,
  terracottaDeep: 0x8f4c3c,
  terracottaLight: 0xe49d7f, // per-building variation
  terracottaDusty: 0xc98a72,
  ochre: 0xcca878,
  sandstone: 0xd9b98c, // paving, kerbs, Hawa Mahal base
  sandstoneShade: 0xb39468,
  limeWhite: 0xf2eadb, // lime-wash borders and motifs on facades
  limeWhiteShade: 0xd6cbb6,

  // Accents
  turquoise: 0x5fa8a0, // faded doors and shutters
  turquoiseShade: 0x417d78,
  marigold: 0xf0a020,
  marigoldShade: 0xc77d12,

  // Bazaar awnings
  awningRed: 0xc0392b,
  awningBlue: 0x2e5e9e,
  awningGreen: 0x4f8a3c,
  awningYellow: 0xe8c547,
  awningCanvas: 0xe6dcc4,

  // Ground
  asphalt: 0x6e6660,
  asphaltLine: 0xcfc6b8,
  asphaltDark: 0x5c5550,
  asphaltLight: 0x7d746c,
  footpath: 0xc7ab84,
  open: 0xb9a578, // squares, chowks, open land
  green: 0x7a8f4a, // gardens
  ground: 0xa89270, // unmapped ground under everything
  groundDark: 0x957f5e,
  groundLight: 0xb8a37f,
  kerb: 0xcbb58e,

  // Trees
  treeDark: 0x4a6533,
  treeMid: 0x67873d,
  treeLight: 0x8ea852,
  trunk: 0x6b4a32,

  // Roof clutter and street props
  tankBlack: 0x2f2b2b, // the ubiquitous black plastic water tank
  dishGrey: 0xbcb6ad,
  autoGreen: 0x4f8a2e, // Jaipur auto-rickshaw body
  autoYellow: 0xf2c230, // auto-rickshaw canopy
  tyre: 0x262222,

  // Diorama base
  plinthSide: 0xb08c62,
  plinthBand: 0x8c6b4a,
  backdropTop: 0xe9dcc6,
  backdropBottom: 0xcdb89a,

  // Light
  shadowWarm: 0x8f6f78, // hemisphere ground colour: warm purple-brown shade instead of grey
  sunWarm: 0xfff0d8,

  // --- Sky (p2-daycycle): add day-cycle colours below this line only ---
  // Key light (sun by day, sky glow at twilight, moon at night)
  keyNoon: 0xfff6e6,
  keyGolden: 0xffc79a, // low sun: the pink glows on terracotta
  keyDusk: 0xf08aa8, // after sunset: rose glow from the western sky
  keyNight: 0x8aa2f0, // moonlight
  // Hemisphere sky / ground fill per preset
  hemiSkyNoon: 0xcfe2ee,
  hemiSkyGolden: 0xf0c0aa,
  hemiSkyDusk: 0x7c80dc,
  hemiSkyNight: 0x3048a0,
  hemiGroundNoon: 0x8f6f78,
  hemiGroundGolden: 0x9a6470,
  hemiGroundDusk: 0x6a3f70,
  hemiGroundNight: 0x1c1f40,
  // Backdrop gradient (top / bottom) per preset
  bgTopNoon: 0xe2eef2,
  bgBottomNoon: 0xcdbfa4,
  bgTopGolden: 0xf2d6be,
  bgBottomGolden: 0xdca592,
  bgTopDusk: 0x5e66b0,
  bgBottomDusk: 0xd08aa0,
  bgTopNight: 0x10163a,
  bgBottomNight: 0x2a2c5e,
  // City lights (unlit, per-instance colour)
  glowWindow: 0xffc767,
  glowWindowWarm: 0xff9f4a,
  glowWindowCool: 0xfff0c8, // the odd tube light
  glowShop: 0xf08a3a, // lit shop interior inside an arch
  glowBulb: 0xfff4c0,
  glowLamp: 0xfff0b8,
  lampOff: 0x8f8a80, // unlit lamp glass
  lampPost: 0x3b3434,
  poolLamp: 0x6a4416, // additive ground pool under a street lamp
  poolShop: 0x4a280c, // additive spill in front of a lit shop
  // --- end Sky (p2-daycycle) ---

  // --- Actors (p2-traffic): add traffic/people/bird colours below this line only ---
  eRickshawBlue: 0x3f7fb0, // battery e-rickshaw bodies
  eRickshawTeal: 0x3a9a86,
  eRickshawRoof: 0xe4ddc8,
  rickshawMaroon: 0x7d2e33, // cycle-rickshaw seat
  rickshawHood: 0x2f3a52,
  busOrange: 0xd9742c, // city bus
  busCream: 0xece0c4,
  busWindow: 0x3b4352,
  camel: 0xc39a64,
  camelShade: 0x9c7648,
  cartWood: 0x8a5a36,
  sacks: 0xd8c8a0,
  cowBrown: 0xa77c5c,
  clothSaffron: 0xe8862a,
  clothRani: 0xd0417e, // "rani pink"
  clothIndigo: 0x34407a,
  clothWhite: 0xeee6d8,
  clothCream: 0xd9c9a3,
  clothMaroon: 0x7d2b35,
  clothGreen: 0x4c8a52,
  clothTurquoise: 0x3a9e9a,
  clothMustard: 0xd8a93a,
  clothRed: 0xc23b30,
  clothKhaki: 0x9c8a62,
  clothGrey: 0x7f7c78,
  skin: 0xb07a58,
  skinDark: 0x8a5a3e,
  hair: 0x2a2220,
  pigeon: 0x8d93a0,
  pigeonDark: 0x5d6270,
  cheel: 0x5a4433, // black kite (Milvus migrans): dark brown body
  cheelWing: 0x3e2f25,
  headlight: 0xfff1c2, // warm headlamp (unlit material: always this bright)
  tailLight: 0xe0372c,
  headBeam: 0x5c4a24, // ADDED to the road (additive), so keep it dim: a warm brightening, not a solid colour

  // --- end Actors (p2-traffic) ---

  // --- Audio UI (p2-sound): add sound-UI colours below this line only ---
  audioIdle: 0xe6dcc4, // sound / listen button face when off (awning canvas)
  audioOn: 0x8fc49a, // button face while sound plays: a soft "live" green

  // --- end Audio UI (p2-sound) ---

  // --- Walls (p3-walls): add walls colours below this line only ---
  wallPink: 0xdc7c6c, // city wall wash: a touch rosier than house terracotta so the ring reads
  wallPinkShade: 0xb9654f, // parapets and bastion bands
  wallPlinth: 0x9c5644, // weathered base course (rain splash darkens it)
  wallCoping: 0xe6a084, // sun-bleached walkway and merlon tops
  gateDark: 0x4a2a22, // deep arch soffits and blind niches
  gateTrim: 0xf3e6cf, // lime-white outlines painted round arches and chhatri eaves
  gateDome: 0xe8a58a, // chhatri cupolas

  // --- end Walls (p3-walls) ---

  // --- Palace (p3-palace): add palace colours below this line only ---
  palaceCream: 0xf0e1bd, // Chandra Mahal, Mubarak Mahal, Pritam Niwas wings: pale cream wash
  palaceCreamShade: 0xd8c39a, // jharokha caps, kiosk platforms
  palaceRose: 0xe2a08b, // the courtyard ring, gates and Diwan-i-Khas: soft palace pink
  palaceOchre: 0xd8b57a, // zenana and service wings
  palaceMarble: 0xf8f4ec, // white marble trim, cornices, elephants, kiosk domes
  palaceRoof: 0xe8d8b6, // flat terrace roofs
  palacePaving: 0xdcc49a, // courtyard flagstones
  palaceOpening: 0x5c3a33, // arches and windows in shade
  palaceGold: 0xd4a33a, // gilt: finials, bangaldar roof, gate fans
  palacePole: 0x4d4037, // flag pole
  palacePeacock: 0x2b6e90, // Pritam Niwas Chowk season gates: Peacock (autumn)
  palaceLotus: 0xe0899e, // Lotus (summer)
  palaceLeheriya: 0x4a8e5b, // Leheriya, the green gate (spring)
  palaceRoseGate: 0xc2505b, // Rose (winter)

  // --- end Palace (p3-palace) ---

  // --- Jantar (p3-jantar): add jantar colours below this line only ---
  jmPlaster: 0xe8c98c, // the instruments' yellow lime plaster over rubble masonry
  jmPlasterShade: 0xc9a46a, // quadrant supports, plinths, compound wall
  jmMarble: 0xf4eee2, // white marble scale faces (quadrant bands, dials, bowls)
  jmScale: 0x6e5844, // engraved hour lines and dark openings
  jmMetal: 0x4a423c, // bronze / iron rings, rods and cross-wires
  jmPaving: 0xd6bd92, // raised stone platforms

  // --- end Jantar (p3-jantar) ---

  // --- Temples (p3-temples): add temples colours below this line only ---
  templePink: 0xdc8f70, // Isarlat / Tripolia / Govind Dev Ji wash (a touch warmer than terracotta)
  templePinkShade: 0xb76a52,
  templePinkDeep: 0x9a5442, // plinth bands, deep reveals
  templeCream: 0xeedfc4, // Govind Dev Ji hall, chhatri pillars
  templeCreamShade: 0xcdb999,
  templeRoof: 0xd8c8a8, // the great flat roof of the satsang hall
  templeArch: 0x5e3329, // shadowed arch openings and doorways
  templeGold: 0xd9a441, // kalash finials
  templeWater: 0x6c9fa8, // garden fountain basin
  templeHedge: 0x587a3a, // clipped garden beds

  // --- end Temples (p3-temples) ---

  // --- Generator v2 (p3-generator): add generator colours below this line only ---
  genCourtyard: 0xcdb48c, // haveli courtyard paving
  genCourtyardPillar: 0xeee3cf, // lime-washed courtyard colonnade
  genGate: 0x6a3a2e, // haveli gateway: deep shadowed arch
  genTempleWash: 0xf1e4d0, // shrine fronts: lime wash with a warm cast
  genShikhara: 0xead6b4, // shrine spire
  genShikharaShade: 0xc9ad84, // amalaka and plinth bands
  genSaffron: 0xe8792a, // temple flag
  genVermilion: 0xc2412d, // shrine door frame (sindoor)
  genDish: 0xd8d3ca, // satellite dish bowl
  // --- end Generator v2 (p3-generator) ---
  // --- Bazaars (p3-bazaars): add bazaar colours below this line only ---
  bzPink: 0xdd8b6c, // the uniform bazaar wash (one tone along a whole street)
  bzPinkLight: 0xe39a7c, // the odd freshly painted stretch
  bzPinkShade: 0xbf6f55, // pilasters and arch piers
  bzTrim: 0xf5eddd, // lime-white borders: arch outlines, bands, window frames
  bzShop: 0x55302a, // shop interior seen through an arch
  bzOtla: 0xc9ad84, // raised stone shop platform (otla) in front of the arcade
  bzShutter: 0x8e9089, // galvanised rolling shutter
  bzShutterBlue: 0x5d7f8e, // painted shutter
  bzGold: 0xdcac30, // jewellers' gilt sign boards
  bzSilver: 0xc8ccd0, // silversmiths' boards
  bzSignRed: 0xb5322b, // painted lettering strip / red board
  bzGlass: 0x9cc3c4, // display counters
  bzSteel: 0xd3d7d9, // stainless steel utensils
  bzCopper: 0xbc6c3c, // copper and brass pots
  bzBrass: 0xcfa443,

  // --- end Bazaars (p3-bazaars) ---

  // --- Paint (paint-runtime): painted-mode colours below this line only ---
  paintShadow: 0xa69eb4, // live sun shadow multiplied onto the painting (soft cool grey, ~0.65)
  // Day-cycle grade multiplied onto the (daylight) painting, per sun preset
  paintTintNoon: 0xffffff,
  paintTintGolden: 0xfff0e2,
  paintTintDusk: 0xb4a6d0,
  paintTintNight: 0x56609c,
  // --- end Paint (paint-runtime) ---

  // --- Weather (p2-weather): add weather colours below this line only ---
  // Haze / fog tint per sun preset (scene fog colour; also pulled into the backdrop)
  hazeNoon: 0xe2c9a2, // dry-season dust: warm sand-beige
  hazeGolden: 0xe8b48e,
  hazeDusk: 0x9c7f9c,
  hazeNight: 0x2c2c50,
  fogNoon: 0xd8d6cc, // winter morning fog: pale, slightly warm grey
  fogGolden: 0xe0cbbb,
  fogDusk: 0x8a86a8,
  fogNight: 0x34385a,
  rainNoon: 0xa6aab0, // monsoon overcast: cool slate grey
  rainGolden: 0xb0a0a0,
  rainDusk: 0x6a6a8c,
  rainNight: 0x22263e,
  rainStreak: 0xd6e2ea, // falling rain lines
  wetTint: 0xaca69e, // multiplied onto paving when wet (darker, slightly cool)
  puddle: 0x5d6a74, // standing water
  puddleSheen: 0xc4d6e0, // sky glint on a puddle
  // --- end Weather (p2-weather) ---

  // --- Stories (p4-stories): add tours / history / postcard colours below this line only ---
  storiesLime: 0xeee2c4, // pre-1876 wash: lime-white plaster (history slider)
  storiesOchre: 0xe0bf82, // pre-1876 wash: ochre / yellow lime
  storiesPaper: 0xf6ecd6, // postcard card and tour card face
  storiesInk: 0x4a2e26, // postcard ink and rules
  storiesBorder: 0xb5684f, // postcard diamond border band (terracotta shade)
  storiesStamp: 0xc0503a, // stamp accent / Hindi name
  storiesStampFace: 0x9cc9c0, // stamp face: faded turquoise sky behind the pixel Hawa Mahal
  storiesPostmark: 0x3d3f6e, // postmark ink: indigo
  // --- end Stories (p4-stories) ---
  // --- Amber (p4-amber): add Amber island colours below this line only ---
  amberStone: 0xe2c08a, // honey-yellow sandstone of the palace walls
  amberStoneShade: 0xc49d66, // plinths, bands, recessed bays
  amberStoneLight: 0xf0d6a4, // sunlit parapets and copings
  amberCream: 0xf3e6c8, // lime-plastered upper pavilions, chhatri domes
  amberMarble: 0xf7f1e4, // white marble: Diwan-i-Aam roof, Sheesh Mahal colonnade
  amberRedStone: 0xb9644a, // red sandstone columns of the Diwan-i-Aam
  amberOpening: 0x4e3226, // arches and windows in shade
  amberMirror: 0xc9d8e2, // Sheesh Mahal mirror work glinting between the columns
  amberFrescoGreen: 0x5f8f5a, // Ganesh Pol painted facade
  amberFrescoBlue: 0x3f6f9a,
  amberFrescoRed: 0xb5473a,
  amberFrescoGold: 0xd8a63c,
  amberRampart: 0xbfa27a, // rubble-stone ramparts on the ridge (greyer than the palace)
  amberRampartShade: 0x9c8260,
  amberRampartTop: 0xd2b88f, // walkway and merlon tops
  amberJaigarh: 0xb08a6a, // Jaigarh's redder walls on the summit
  amberHillScrub: 0x8d8a55, // Aravalli scrub (dry olive)
  amberHillDry: 0xa8935e, // bare dry slope
  amberHillRock: 0x9a8064, // exposed rock
  amberHillRockDark: 0x7d6650,
  amberGrass: 0x7f9a4e, // watered lake shore and garden lawns
  amberEarth: 0x9b7650, // island sides: earth strata
  amberEarthDark: 0x7d5c3e,
  amberEarthLight: 0xb48d62,
  amberRockUnder: 0x6e5644, // the hanging rock under the floating island
  amberSaffron: 0xe8902a, // Kesar Kyari saffron beds
  amberHedge: 0x4f7438, // clipped bed borders
  amberMustard: 0xd8bf3e, // mustard fields along Amer Road
  amberField: 0xa3a05a, // fallow / green fields
  amberRoad: 0x6e6660, // road asphalt (as the city's)
  amberRoadLine: 0xe2dccd,
  amberVerge: 0xc4a77c, // dusty road shoulders
  amberJeep: 0x5d6b3a, // olive Amer jeep
  amberJeepTop: 0xe4dcc4, // canvas hood
  amberElephant: 0x8e8580, // painted elephant (grey)
  amberElephantCloth: 0xc23b30, // its red saddle cloth
  // Maota Lake per sun preset (unlit: water mirrors the sky)
  amberWaterNoon: 0x5a97a2,
  amberWaterGolden: 0x7d9c9a,
  amberWaterDusk: 0x6a5f9a,
  amberWaterNight: 0x1e2648,
  amberRippleNoon: 0xa9d0cc,
  amberRippleGolden: 0xf0c49a,
  amberRippleDusk: 0xd890b0,
  amberRippleNight: 0x4a5a90,
  amberGlow: 0xffc767, // fort lit at night
  // --- end Amber (p4-amber) ---
  // --- Hills (p4-hills): add hills / Nahargarh / Jal Mahal colours below this line only ---
  // Terrain (one colour per low-poly face)
  hillPlain: 0xb09c76, // dry plain beyond the walls (a touch greener than the city ground)
  hillPlainDark: 0xa08c68,
  hillPlainLight: 0xbfac86,
  hillScrub: 0x8f8a58, // dhok scrub on the Aravalli slopes: dusty olive
  hillScrubDark: 0x75754a, // folds and north faces
  hillScrubLight: 0xa49c66,
  hillRock: 0xa48a70, // bare quartzite on steep faces
  hillRockDark: 0x8a705c,
  hillRockLight: 0xbca58a, // the sunlit crest
  hillLakeBed: 0x5a6450, // under the water (barely seen)
  hillTree: 0x5f7038, // scattered scrub trees on the hills
  hillTreeDark: 0x4a5a2e,
  // Nahargarh: ochre-buff stone walls, the cream-ochre Madhavendra Bhawan
  fortStone: 0xcfa66c,
  fortStoneShade: 0xa98551,
  fortMerlon: 0xe0bf86,
  fortPalace: 0xe8c890,
  fortPalaceShade: 0xcfae78,
  fortTrim: 0xf4e9d4,
  fortOpening: 0x5a3a2c,
  fortRoof: 0xd8c09a,
  fortDome: 0xeedcb8,
  // Jal Mahal: warm buff sandstone, lime-white trim, the dark tide line
  jalStone: 0xd8a878,
  jalStoneShade: 0xb98a5e,
  jalTrim: 0xf2e2c6,
  jalDome: 0xe9c896,
  jalOpening: 0x4e3026,
  jalWet: 0x7c6a52,
  jalGarden: 0x7a9250, // the roof garden on the terrace
  // Man Sagar: water by time of day (unlit) and the reflection tint multiplied onto mirrored colours
  waterNoon: 0x6c97a2,
  waterGolden: 0x8a9ca8,
  waterDusk: 0x55598e,
  waterNight: 0x1a2244,
  reflectNoon: 0xa8bcc0,
  reflectGolden: 0xe6b49a,
  reflectDusk: 0xa48ab8,
  reflectNight: 0x404a80,
  waterRipple: 0xd6e4e8, // light ripple lines on the water
  // --- end Hills (p4-hills) ---
  // --- Kites (feat-kites): add kite colours below this line only ---
  // Paper kites (patang): saturated so they read against the sky at 3 px texels
  kiteRed: 0xd8322a,
  kiteSaffron: 0xf08a1c,
  kiteMarigold: 0xf5c02a,
  kiteMagenta: 0xd02a8a,
  kiteGreen: 0x2f9a48,
  kiteWhite: 0xf4efe4,
  kiteSpar: 0x5a3a22, // bamboo spine (sprite models)
  kiteString: 0x3a3230, // manjha: thin and dark
  kiteSpool: 0xc89a3a, // the charkhi the kid holds
  // --- end Kites (feat-kites) ---

  // Lines
  outline: 0x3a2622, // 1 px depth-edge outline (warm dark brown, never pure black)

  // Sky
  skyDay: 0xbfd8e6,
  skyDusk: 0xe8a37a,
  skyNight: 0x1c2240,
} as const;

export type PaletteKey = keyof typeof palette;

/** Multiplicative tint (r, g, b in 0..1) applied to lit colours at a time of day. */
export interface Tint {
  r: number;
  g: number;
  b: number;
}

export const tints = {
  noon: { r: 1.0, g: 1.0, b: 1.0 },
  golden: { r: 1.08, g: 0.92, b: 0.78 }, // the pink glows
  dusk: { r: 0.72, g: 0.66, b: 0.9 }, // blue hour
  night: { r: 0.32, g: 0.36, b: 0.6 },
} as const satisfies Record<string, Tint>;

export type TintKey = keyof typeof tints;

/** Background colour per time of day. */
export const skyFor: Record<TintKey, number> = {
  noon: palette.skyDay,
  golden: palette.skyDusk,
  dusk: palette.skyDusk,
  night: palette.skyNight,
};
