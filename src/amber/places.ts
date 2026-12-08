import type { Place } from '../ui/places';

/*
 * Info-card places on the Amber island (p4-amber). Island data coords (x east, y north),
 * metres. Static and small, so main.ts can hand them to the pins before the island loads.
 * Card text comes live from Wikipedia when a card opens (never in shot mode); `blurb` is the
 * fallback.
 */

const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0],
];

export const AMBER_PLACES: Place[] = [
  {
    id: 'amer-fort',
    name: 'Amber Fort',
    nameHi: 'आमेर का किला',
    wiki: 'Amer Fort',
    blurb:
      'The hill palace of the Kachhwaha rulers, begun by Raja Man Singh I in 1592 and enlarged for over a century, in honey sandstone and marble. Courts climb the slope: Jaleb Chowk, the Diwan-i-Aam, the painted Ganesh Pol, the mirror-work Sheesh Mahal and the old Man Singh palace. Part of the UNESCO Hill Forts of Rajasthan.',
    anchor: [-10, 24],
    height: 32,
    priority: 3,
    zone: [rect(-90, -46, 54, 80)],
  },
  {
    id: 'maota-lake',
    name: 'Maota Lake',
    nameHi: 'मावठा झील',
    wiki: 'Maota Lake',
    blurb: 'The lake at the foot of the fort. It collected rain off the hills and was the palace’s main water supply, lifted up the slope to the courts above.',
    anchor: [52, -66],
    height: 2,
    priority: 2,
    zone: [rect(-52, -98, 96, -30)],
  },
  {
    id: 'kesar-kyari',
    name: 'Kesar Kyari',
    nameHi: 'केसर क्यारी',
    wiki: null,
    blurb: 'A terraced garden island in Maota Lake with star-shaped beds, laid out for saffron (kesar) to please the palace; today it is planted with flowers.',
    anchor: [-4, -58],
    height: 4,
    priority: 2,
    zone: [rect(-17, -71, 9, -45)],
  },
  {
    id: 'jaigarh-fort',
    name: 'Jaigarh Fort',
    nameHi: 'जयगढ़ किला',
    wiki: 'Jaigarh Fort',
    blurb: 'The fortress on the Cheel ka Teela ridge above Amber, built by Jai Singh II in 1726 to guard the palace below; home of the Jaivana cannon. Tunnels link it to Amber.',
    anchor: [-100, 82],
    height: 64,
    priority: 2,
    zone: [rect(-116, 68, -84, 96)],
  },
  {
    id: 'jal-mahal',
    name: 'Jal Mahal',
    nameHi: 'जल महल',
    wiki: 'Jal Mahal',
    blurb: 'The “water palace” in Man Sagar lake on the road from Jaipur to Amber; its lower storeys sit under the water when the lake is full.',
    anchor: [0, -585],
    height: 10,
    priority: 1,
    zone: [rect(-32, -610, 32, -560)],
  },
];
