// A picture a settings page keeps by its image ID (images:register).
import { ImageIcon, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import { errorMessage } from "~/lib/naru";
import { uploadImage } from "~/lib/upload-image";

/**
 * A picture the settings keep by its image ID (images:register): its
 * preview, and the ID to send, undefined while unchanged and null once
 * removed.
 */
export function useImageChoice(initialUrl: string | null | undefined) {
  const [preview, setPreview] = useState(initialUrl ?? null);
  const [id, setId] = useState<string | null | undefined>();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const select = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      setError("이미지 파일만 업로드 가능합니다");
      return;
    }
    setUploading(true);
    setError("");
    setPreview(URL.createObjectURL(file));
    try {
      const image = await uploadImage(file);
      setId(image.id);
      setPreview(image.url);
    } catch (err) {
      setError(errorMessage(err, "이미지 업로드에 실패했습니다"));
      setPreview(initialUrl ?? null);
    } finally {
      setUploading(false);
    }
  };
  const remove = () => {
    setPreview(null);
    setId(null);
  };
  /** Once `id` is saved: unchanged again. */
  const saved = () => setId(undefined);
  return { preview, id, uploading, error, select, remove, saved };
}

export function ImageChoiceField({
  label,
  choice,
  imageClassName = "w-full h-auto",
}: {
  label: string;
  imageClassName?: string;
  choice: ReturnType<typeof useImageChoice>;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <div className="border-2 border-dashed border-border rounded-lg p-4">
        {choice.preview ? (
          <div className="relative">
            <img
              src={choice.preview}
              alt="미리보기"
              className={`${imageClassName} rounded`}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="absolute top-2 right-2"
              onClick={choice.remove}
              disabled={choice.uploading}
            >
              <X className="h-4 w-4" />
            </Button>
            {choice.uploading && (
              <div className="absolute inset-0 bg-black/50 flex items-center justify-center rounded">
                <div className="text-white text-sm">업로드 중...</div>
              </div>
            )}
          </div>
        ) : (
          <div className="text-center">
            <ImageIcon className="mx-auto h-12 w-12 text-muted-foreground" />
            <div className="mt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => fileRef.current?.click()}
                disabled={choice.uploading}
              >
                이미지 선택
              </Button>
            </div>
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) choice.select(file);
            e.target.value = "";
          }}
        />
      </div>
      {choice.error && (
        <p className="text-sm text-destructive">{choice.error}</p>
      )}
    </div>
  );
}
