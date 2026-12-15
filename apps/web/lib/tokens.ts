import tokens from "@/vendor/brand/tokens.json";

/** A colour from the vendored brand tokens (for places CSS can't reach: viewport meta, QR codes). */
export const token = (name: keyof typeof tokens.color): string => tokens.color[name];
