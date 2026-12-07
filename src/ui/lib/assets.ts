/**
 * Where bundled content assets (audio, stroke data) are served from. Content packs refer to
 * them by relative path (audio/word-1234.ogg); everything ships inside the app, offline.
 */
export const contentAssetUrl = (ref: string): string => `/content/${ref}`;
