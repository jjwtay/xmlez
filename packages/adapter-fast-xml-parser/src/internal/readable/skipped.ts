/** What has no declarations in it, for regular expressions. */

/** The pattern of comments, instructions and quoted values. */
export const SKIPPED: string = String.raw`<!--[\s\S]*?-->|<\?[\s\S]*?\?>|"[^"]*"|'[^']*'`;
