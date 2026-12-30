import { useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Save, Sparkles } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import {
  ImageChoiceField,
  useImageChoice,
} from "~/components/admin/image-choice";
import type { SiteEffect } from "~/components/site-backdrop";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";
import { useCurrentInstance } from "~/hooks/useCurrentInstance";
import { SESSION_KEY, type Session } from "~/hooks/useSession";
import { errorMessage, mutate } from "~/lib/naru";
import { DEFAULT_REACTIONS, emojiIn, MAX_REACTIONS } from "~/lib/reactions";
import { APP_TITLE } from "~/lib/site-title";

const EFFECTS: { value: SiteEffect | null; label: string }[] = [
  { value: null, label: "없음" },
  { value: "snow", label: "눈" },
  { value: "petals", label: "꽃잎" },
  { value: "rain", label: "비" },
];

const USUAL = DEFAULT_REACTIONS.map(({ emoji }) => emoji);

type Appearance = Pick<
  Session["instance"],
  | "site_title"
  | "icon_image_url"
  | "background_image_url"
  | "background_effect"
  | "reactions"
>;

/**
 * The site's name and icon in the tab, the picture and effect behind its
 * pages, and the emoji its reaction pickers offer (community:setAppearance).
 */
export function SiteLookSettings() {
  const {
    siteTitle,
    iconImageUrl,
    backgroundImageUrl,
    backgroundEffect,
    reactions,
  } = useCurrentInstance();
  const queryClient = useQueryClient();
  const titleId = useId();
  const reactionsId = useId();
  const [title, setTitle] = useState(siteTitle ?? "");
  const icon = useImageChoice(iconImageUrl);
  const background = useImageChoice(backgroundImageUrl);
  const [effect, setEffect] = useState(backgroundEffect);
  const [typed, setTyped] = useState((reactions ?? USUAL).join(" "));
  const [isSaving, setIsSaving] = useState(false);

  const emoji = emojiIn(typed);
  const chosen =
    !emoji.length || emoji.join(" ") === USUAL.join(" ") ? null : emoji;
  const tooMany = emoji.length > MAX_REACTIONS;

  const changes: Record<string, unknown> = {
    ...(title.trim() !== (siteTitle ?? "") && {
      site_title: title.trim() || null,
    }),
    ...(icon.id !== undefined && { icon_image_id: icon.id }),
    ...(background.id !== undefined && { background_image_id: background.id }),
    ...(effect !== backgroundEffect && { background_effect: effect }),
    ...((chosen ?? []).join(" ") !== (reactions ?? []).join(" ") && {
      reactions: chosen,
    }),
  };
  const changed = Object.keys(changes).length > 0;

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const saved = await mutate<Appearance>(
        "community:setAppearance",
        changes,
      );
      icon.saved();
      background.saved();
      setTyped((saved.reactions ?? USUAL).join(" "));
      // The page shows it at once (SiteIdentity, SiteBackdrop).
      queryClient.setQueryData<Session | null>(SESSION_KEY, (prev) =>
        prev ? { ...prev, instance: { ...prev.instance, ...saved } } : prev,
      );
      toast.success("저장했습니다.");
    } catch (error) {
      toast.error(errorMessage(error, "저장하지 못했습니다"));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="bg-card rounded-2xl shadow-sm border border-border overflow-hidden mt-6">
      <div className="px-6 py-8 bg-primary/10">
        <div className="flex items-center gap-3">
          <Sparkles className="h-8 w-8 text-primary" />
          <div>
            <h2 className="text-xl font-bold text-foreground">
              사이트 이름과 배경
            </h2>
            <p className="text-sm text-muted-foreground">
              브라우저 탭, 화면 뒤 배경, 반응 이모지
            </p>
          </div>
        </div>
      </div>

      <div className="p-6 space-y-8">
        <div className="space-y-3">
          <label
            htmlFor={titleId}
            className="text-sm font-semibold text-foreground"
          >
            사이트 이름
          </label>
          <Input
            id={titleId}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={60}
            placeholder={APP_TITLE}
          />
          <p className="text-sm text-muted-foreground">
            브라우저 탭과 링크 미리보기에 나오는 이름입니다. 비워두면 “
            {APP_TITLE}”로 나옵니다.
          </p>
        </div>

        <div className="space-y-3">
          <ImageChoiceField
            label="사이트 아이콘 (선택사항)"
            choice={icon}
            imageClassName="mx-auto h-24 w-24 object-contain"
          />
          <p className="text-sm text-muted-foreground">
            탭과 휴대폰 홈 화면에 나오는 그림입니다. 정사각형 PNG가 좋아요.
          </p>
        </div>

        <div className="space-y-3">
          <ImageChoiceField label="배경 그림 (선택사항)" choice={background} />
          <p className="text-sm text-muted-foreground">
            글이 잘 읽히도록 화면 양옆에는 또렷하게, 글 뒤에는 옅게 보입니다.
          </p>
        </div>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-foreground">
            배경 효과
          </legend>
          <div className="flex flex-wrap gap-2">
            {EFFECTS.map(({ value, label }) => (
              <button
                key={label}
                type="button"
                aria-pressed={effect === value}
                onClick={() => setEffect(value)}
                className={`px-4 h-9 text-sm rounded-full border transition-colors ${
                  effect === value
                    ? "border-primary bg-primary/10 text-primary font-semibold"
                    : "border-border text-muted-foreground hover:text-foreground hover:bg-accent"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            화면에 천천히 내립니다. 멤버는 설정에서 끌 수 있고, 기기에서 동작
            줄이기를 켠 사람에게는 보이지 않아요.
          </p>
        </fieldset>

        <div className="space-y-3">
          <label
            htmlFor={reactionsId}
            className="text-sm font-semibold text-foreground"
          >
            반응 이모지
          </label>
          <div className="flex gap-2">
            <Input
              id={reactionsId}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={USUAL.join(" ")}
              className="text-lg"
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => setTyped(USUAL.join(" "))}
              disabled={chosen === null}
            >
              <RotateCcw className="h-4 w-4" />
              기본값
            </Button>
          </div>
          <p
            className={`text-sm ${tooMany ? "text-destructive" : "text-muted-foreground"}`}
          >
            {tooMany
              ? `${MAX_REACTIONS}개까지 고를 수 있습니다. 지금은 ${emoji.length}개예요.`
              : `게시물과 메시지에서 고를 수 있는 이모지를 순서대로 적어 주세요. 최대 ${MAX_REACTIONS}개이고, 이미 달린 반응은 목록에서 빼도 남습니다.`}
          </p>
        </div>

        <div className="pt-4 border-t border-border">
          <Button
            onClick={handleSave}
            disabled={
              !changed ||
              tooMany ||
              isSaving ||
              icon.uploading ||
              background.uploading
            }
            className="w-full h-12 text-base font-medium"
          >
            {isSaving ? (
              <div className="flex items-center gap-2">
                <Spinner className="h-4 w-4" />
                저장 중...
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Save className="h-4 w-4" />
                저장
              </div>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
