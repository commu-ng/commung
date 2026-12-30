import { useCurrentInstance } from "~/hooks/useCurrentInstance";

export interface ReactionChoice {
  emoji: string;
  label: string;
}

/** The emoji the pickers offer until the owner chooses others. */
export const DEFAULT_REACTIONS: readonly ReactionChoice[] = [
  { emoji: "❤️", label: "좋아요" },
  { emoji: "🎉", label: "축하" },
  { emoji: "😂", label: "웃김" },
  { emoji: "😲", label: "놀람" },
  { emoji: "🤔", label: "생각" },
  { emoji: "😢", label: "슬픔" },
  { emoji: "👀", label: "주목" },
];

/** As many as community:setAppearance takes. */
export const MAX_REACTIONS = 24;

const LABELS = new Map(
  DEFAULT_REACTIONS.map(({ emoji, label }) => [emoji, label]),
);

/**
 * The emoji the reaction pickers offer: the owner's, or the usual ones.
 * Reactions already given show whatever is offered now.
 */
export function useReactionChoices(): readonly ReactionChoice[] {
  const { reactions } = useCurrentInstance();
  if (!reactions?.length) return DEFAULT_REACTIONS;
  return reactions.map((emoji) => ({
    emoji,
    label: LABELS.get(emoji) ?? emoji,
  }));
}

const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u;

/** The emoji community:setAppearance takes in what someone typed, each once, in order; the rest is left out. */
export function emojiIn(text: string): string[] {
  const found = new Set<string>();
  for (const { segment } of new Intl.Segmenter("ko", {
    granularity: "grapheme",
  }).segment(text))
    if (EMOJI.test(segment) && !/\p{L}/u.test(segment) && segment.length <= 10)
      found.add(segment);
  return [...found];
}
