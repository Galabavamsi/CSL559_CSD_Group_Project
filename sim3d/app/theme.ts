// Colours. The brand colours are the phone app's (mobile/src/theme/colors.ts in the team repository): a leaf green,
// a tomato accent, a mango highlight and warm paper neutrals.
export const C = {
  paper: '#FBF7F0', surface: '#FFFCF7', surfaceAlt: '#F3EDE1', line: '#D8CFC0', outline: '#82796B',
  ink: '#1F1B16', inkSoft: '#4F473C', green: '#2A8540', greenSoft: '#CBEFC6', tomato: '#C7402A', tomatoSoft: '#FFDAD2',
  mango: '#E8A317', mangoSoft: '#FFE9B8', ground: '#EFE8DA', city: '#E3DACA', road: '#B9AE9C', cold: '#5B9BD5', frozen: '#8E7CC3',
};
// One colour per hub, so a zone, its hub and its agents read as one family. Chosen to stay apart for common
// colour-vision differences; status is never shown by hue alone (busy and closed also change shape and label).
export const HUB_COLOURS = ['#2A8540', '#2F6DB5', '#A65E2E', '#7B4BA8', '#0098B0', '#B0306A', '#C9701F', '#5F6FD0', '#4A5568', '#8A5A00'];   // first eight pass the dataviz palette validator (light surface)
export const hubColour = (id: number) => HUB_COLOURS[(id - 1) % HUB_COLOURS.length];
export const ZONE_COLOUR: Record<string, string> = { ambient: '#C9A66B', chilled: C.cold, frozen: C.frozen };
