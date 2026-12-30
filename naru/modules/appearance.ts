// The parts of the owner's look that community:setAppearance sets: the
// site's name in the tab and its icon, the picture and the falling effect
// behind the pages, and the emoji the reaction pickers offer.
import { type Ctx, invalid } from "./core.js";

const EFFECTS = ["snow", "petals", "rain"];

/** How many emoji the pickers may offer. */
export const MAX_REACTIONS = 24;

/** What falls behind the pages, or null for nothing. */
export function effectOf(ctx: Ctx, value: unknown): string | null {
  if (value === null || value === "") return null;
  if (typeof value !== "string" || !EFFECTS.includes(value))
    invalid(ctx, "배경 효과가 올바르지 않습니다.");
  return value;
}

// One emoji: a pictograph, a flag or a keycap, with no letters or spaces
// beside it, as short as a message's reaction may be (messages.ts emojiOf).
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u;
const isEmoji = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 10 &&
  EMOJI.test(value) &&
  !/[\p{L}\s]/u.test(value);

/** The emoji to offer, as stored; null (or none) offers the usual ones. */
export function reactionsOf(ctx: Ctx, value: unknown): string | null {
  if (value === null) return null;
  if (!Array.isArray(value)) invalid(ctx, "반응 이모지가 올바르지 않습니다.");
  const emoji = [...new Set(value as unknown[])];
  if (!emoji.length) return null;
  if (emoji.length > MAX_REACTIONS)
    invalid(ctx, `반응 이모지는 ${MAX_REACTIONS}개까지 고를 수 있습니다.`);
  if (!emoji.every(isEmoji))
    invalid(ctx, "반응에는 이모지만 넣을 수 있습니다.");
  return JSON.stringify(emoji);
}
