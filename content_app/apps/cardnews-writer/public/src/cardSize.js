export const CARD_SIZES = Object.freeze({
  "4:5": Object.freeze({ width: 1080, height: 1350 }),
  "1:1": Object.freeze({ width: 1080, height: 1080 })
});

export const DEFAULT_CARD_SIZE = "4:5";

export function normalizeCardSize(value) {
  return Object.hasOwn(CARD_SIZES, value) ? value : DEFAULT_CARD_SIZE;
}

export function cardSizeDimensions(value) {
  return CARD_SIZES[normalizeCardSize(value)];
}

export function cardSizeClass(value) {
  return `size-${normalizeCardSize(value).replace(":", "")}`;
}
