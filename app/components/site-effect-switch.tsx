import { useId } from "react";
import { useCurrentInstance } from "~/hooks/useCurrentInstance";
import { useSiteEffectShown } from "~/lib/site-effect";

/** Each reader's own switch for the falling effect, where the site has one. */
export function SiteEffectSwitch() {
  const { backgroundEffect } = useCurrentInstance();
  const [shown, setShown] = useSiteEffectShown();
  const switchId = useId();
  if (!backgroundEffect) return null;
  return (
    <div className="mt-6 bg-card rounded-2xl shadow-sm border border-border p-6">
      <label
        htmlFor={switchId}
        className="flex items-center gap-2 text-sm font-semibold text-foreground"
      >
        <input
          id={switchId}
          type="checkbox"
          checked={shown}
          onChange={(e) => setShown(e.target.checked)}
          className="h-4 w-4 accent-primary"
        />
        배경 효과 보기
      </label>
      <p className="text-sm text-muted-foreground mt-2">
        화면에 내리는 효과를 이 기기에서만 켜고 끕니다. 기기에서 동작 줄이기를
        켰다면 효과는 보이지 않아요.
      </p>
    </div>
  );
}
