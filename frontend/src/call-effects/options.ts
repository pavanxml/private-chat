export const callFilters = {
  original: 'Original',
  warm: 'Warm',
  cool: 'Cool',
  vivid: 'Vivid',
  soft: 'Soft glow',
  vintage: 'Vintage',
  mono: 'Black and white',
  glasses: 'Sunglasses',
  hearts: 'Heart glasses',
  clown: 'Clown nose',
  sparkles: 'Sparkles',
  eyes: 'Big eyes',
  smile: 'Wide smile',
} as const;

export const callBackgrounds = {
  original: 'Original',
  blur: 'Blur',
  studio: 'Green studio',
  twilight: 'Twilight',
  ocean: 'Ocean',
  sunset: 'Sunset',
  photo: 'Your photo',
} as const;

export type CameraEffects = {
  filter: keyof typeof callFilters;
  background: keyof typeof callBackgrounds;
  photo?: File;
};

export const originalCamera: CameraEffects = { filter: 'original', background: 'original' };

export const callEmojis = {
  '👍': 'Thumbs up',
  '❤️': 'Heart',
  '😂': 'Laugh',
  '👏': 'Applause',
  '🎉': 'Celebrate',
  '😮': 'Surprised',
} as const;

export type CallEmoji = keyof typeof callEmojis;

export function isCallEmoji(value: unknown): value is CallEmoji {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(callEmojis, value);
}
