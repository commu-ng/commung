import { type CSSProperties, useEffect, useState } from "react";
import { useCurrentInstance } from "~/hooks/useCurrentInstance";
import { useSiteEffectShown } from "~/lib/site-effect";

/** What may fall behind the pages (community:setAppearance). */
export type SiteEffect = "snow" | "petals" | "rain";

const COUNT: Record<SiteEffect, number> = { snow: 40, petals: 24, rain: 60 };

const between = (min: number, max: number) => min + Math.random() * (max - min);

function pieces(effect: SiteEffect): CSSProperties[] {
  return Array.from({ length: COUNT[effect] }, () => {
    const size = effect === "petals" ? between(8, 14) : between(2, 7);
    const seconds = effect === "rain" ? between(0.8, 1.6) : between(9, 21);
    return {
      left: `${between(0, 100)}%`,
      width: effect === "rain" ? "1px" : `${size}px`,
      height: effect === "rain" ? `${between(12, 22)}px` : `${size}px`,
      opacity: between(0.5, 1),
      animationDuration: `${seconds}s`,
      // Already falling when the page opens.
      animationDelay: `${-between(0, seconds)}s`,
      "--drift": effect === "rain" ? "-3vh" : `${between(-60, 60)}px`,
    } as CSSProperties;
  });
}

/** Drawn in app.css, which leaves it out for readers who ask for less motion. */
function FallingEffect({ effect }: { effect: SiteEffect }) {
  const [drawn] = useState(() => pieces(effect));
  return (
    <div className="site-effect" data-effect={effect} aria-hidden="true">
      {drawn.map((style, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the pieces never change order.
        <span key={index} style={style} />
      ))}
    </div>
  );
}

/**
 * The owner's picture behind the pages and what falls over it. With either,
 * `site-backdrop` on <html> has the pages let it through under a wash of
 * the background colour (app.css); with neither, nothing changes.
 */
export function SiteBackdrop() {
  const { backgroundImageUrl, backgroundEffect } = useCurrentInstance();
  const [effectShown] = useSiteEffectShown();
  const effect = effectShown ? backgroundEffect : null;
  const backdrop = backgroundImageUrl !== null || effect !== null;

  useEffect(() => {
    if (!backdrop) return;
    document.documentElement.classList.add("site-backdrop");
    return () => document.documentElement.classList.remove("site-backdrop");
  }, [backdrop]);

  return (
    <>
      {backgroundImageUrl && (
        <div
          className="site-picture"
          aria-hidden="true"
          style={{
            backgroundImage: `url(${JSON.stringify(backgroundImageUrl)})`,
          }}
        />
      )}
      {effect && <FallingEffect key={effect} effect={effect} />}
    </>
  );
}
