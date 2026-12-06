# p3-gate-cards decisions

Stream: labels and info cards for the eight city gates. Only `data/places.curated.json` changes; pins, search and minimap dots come from places, so no code changes.

- **One place per gate**, same ids as the gates in the `walls` landmark (`data/build/walled/landmarks.json` `data.gates`): `chandpol`, `suraj-pol`, `zorawar-singh-gate`, `gangapol`, `ajmeri-gate`, `new-gate-man-gate`, `sanganeri-gate`, `ghat-gate`. The place shows as "New Gate" (the gate's data name is "New Gate (Man Gate)"; the shorter name fits the pin).
- **Zone `circle:<x>,<y>,12`** at each gate's road point (`at`, after the curated per-gate overrides), height 14 m (about the top of the tower chhatris), priority 3 like the other landmarks. The `walls` landmark has no place of its own, so the circles don't clash with a landmark zone. If a gate moves in `data/landmarks.curated.json`, its circle has to move with it (the coordinates are copied, not linked).
- **No Wikipedia titles.** On 2026-12-05 the English Wikipedia API had no article (or redirect) for any of: Chandpol, Chandpole, Sanganeri Gate, Ajmeri Gate, Jaipur, New Gate, Jaipur, Ghat Gate, Suraj Pol, Zorawar Singh Gate, Gangapol, Gangapole ("Ajmeri Gate" redirects to the Delhi gate). So every gate is blurb-only (`wiki: null`), like Isarlat.
- **Blurbs are general and marked `review: true`:** where the gate stands, the road or bazaar through it and where the road goes (Ajmer, Sanganer, Amer, Galta), plus the Sun/Moon pairing of Suraj Pol and Chandpol. New Gate's "opened in the twentieth century" should be fact-checked.
