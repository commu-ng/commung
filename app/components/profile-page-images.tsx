import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ImageIcon, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { ImageCropper, isMovingPicture } from "~/components/image-cropper";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { errorMessage, mutate, query } from "~/lib/naru";
import {
  ALLOWED_IMAGE_TYPES,
  MAX_IMAGE_FILE_SIZE,
  uploadImage,
} from "~/lib/upload-image";
import type { Profile } from "~/types/profile";

const PICTURES = {
  portrait: {
    mutation: "profiles:setPortrait",
    title: "큰 이미지",
    description:
      "프로필 화면에서 동그란 사진 대신 크게 보이는 세로 그림입니다. 게시물과 목록에는 동그란 사진이 그대로 나와요.",
    aspect: 3 / 4,
    outputWidth: 900,
    frame: "aspect-[3/4] w-28",
  },
  cover: {
    mutation: "profiles:setCover",
    title: "헤더 배경",
    description: "프로필 화면 위쪽, 이름 뒤에 깔리는 가로 그림입니다.",
    aspect: 2,
    outputWidth: 1600,
    frame: "aspect-[2/1] w-full max-w-sm",
  },
} as const;

type Kind = keyof typeof PICTURES;

function PagePicture({
  kind,
  url,
  profileId,
  onChanged,
}: {
  kind: Kind;
  url: string | null;
  profileId: string;
  onChanged: () => Promise<unknown>;
}) {
  const picture = PICTURES[kind];
  const inputRef = useRef<HTMLInputElement>(null);
  const [cropping, setCropping] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (file: File | null) => {
    setCropping(null);
    setBusy(true);
    try {
      const image = file ? await uploadImage(file) : null;
      await mutate(picture.mutation, {
        profile_id: profileId,
        image_id: image?.id ?? null,
      });
      await onChanged();
      toast.success("저장했습니다.");
    } catch (error) {
      toast.error(errorMessage(error, "저장하지 못했습니다"));
    } finally {
      setBusy(false);
    }
  };

  const pick = async (file: File) => {
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      toast.error("이미지 파일만 업로드 가능합니다 (JPG, PNG, GIF, WebP)");
      return;
    }
    if (file.size > MAX_IMAGE_FILE_SIZE) {
      toast.error("이미지 크기는 25MB 이하여야 합니다");
      return;
    }
    if (await isMovingPicture(file)) await save(file);
    else setCropping(file);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <ImageIcon className="h-4 w-4 text-muted-foreground" />
        {picture.title}
      </div>
      <div
        className={`relative overflow-hidden rounded-lg border border-border bg-muted ${picture.frame}`}
      >
        {url ? (
          <img
            src={url}
            alt={picture.title}
            className="h-full w-full object-cover object-top"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
            없음
          </div>
        )}
        {busy && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50">
            <Spinner className="h-5 w-5 text-white" />
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="text-sm"
        >
          <Upload className="h-4 w-4 mr-2" />
          {url ? "바꾸기" : "올리기"}
        </Button>
        {url && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => save(null)}
            disabled={busy}
            className="text-sm"
          >
            지우기
          </Button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{picture.description}</p>
      <input
        ref={inputRef}
        type="file"
        accept={ALLOWED_IMAGE_TYPES.join(",")}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void pick(file);
        }}
      />
      {cropping && (
        <ImageCropper
          file={cropping}
          aspect={picture.aspect}
          outputWidth={picture.outputWidth}
          title={`${picture.title} 자르기`}
          onCancel={() => setCropping(null)}
          onDone={save}
          onUnreadable={save}
        />
      )}
    </div>
  );
}

/** The pictures of a profile's own page, each saved as it is chosen. */
export function ProfilePageImages({ profile }: { profile: Profile }) {
  const queryClient = useQueryClient();
  const { data: page } = useQuery({
    queryKey: ["profile", profile.username],
    queryFn: () =>
      query<Profile>("profiles:get", { username: profile.username }),
  });
  const changed = () =>
    queryClient.invalidateQueries({ queryKey: ["profile", profile.username] });
  return (
    <>
      <PagePicture
        kind="portrait"
        url={page?.portrait_url ?? null}
        profileId={profile.id}
        onChanged={changed}
      />
      <PagePicture
        kind="cover"
        url={page?.cover_url ?? null}
        profileId={profile.id}
        onChanged={changed}
      />
    </>
  );
}
