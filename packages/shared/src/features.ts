/**
 * Captions are switched off for the whole platform (D-452): the client's videos already have captions drawn into the
 * picture. While this is false nothing makes, asks for, checks, lists or plays captions, and no screen mentions them.
 * The code and the stored data are kept, so setting this to true brings the feature back.
 */
export const CAPTIONS_FEATURE: boolean = false;
