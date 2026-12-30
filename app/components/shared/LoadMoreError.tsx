interface LoadMoreErrorProps {
  /** What could not be loaded, such as "게시물". */
  what: string;
  onRetry: () => void;
}

/** Under a list whose next page failed: what loaded stays, with a retry. */
export function LoadMoreError({ what, onRetry }: LoadMoreErrorProps) {
  return (
    <div className="p-6 text-center" role="alert">
      <p className="text-sm text-muted-foreground mb-2">
        {what}을 더 불러오지 못했습니다
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="text-sm font-medium text-primary hover:underline"
      >
        다시 불러오기
      </button>
    </div>
  );
}
