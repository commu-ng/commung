import { AlertTriangle, Eye } from "lucide-react";
import type MarkdownIt from "markdown-it";
import {
  createContext,
  type MouseEvent,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router";

/**
 * Whether posts show in full: on a post's own page, among announcements and
 * in search results. Elsewhere a long one stops after a few lines, with a
 * "더보기" button.
 */
export const FullPostContext = createContext(false);

interface PostCardContentProps {
  content: string;
  contentWarning?: string | null;
  md: MarkdownIt;
  isReply?: boolean;
  showContentWarningContent?: boolean;
  onToggleContentWarning?: (show: boolean) => void;
}

export function PostCardContent({
  content,
  contentWarning,
  md,
  isReply = false,
  showContentWarningContent: externalShowContentWarningContent,
  onToggleContentWarning,
}: PostCardContentProps) {
  const [
    internalShowContentWarningContent,
    setInternalShowContentWarningContent,
  ] = useState(false);

  const showContentWarningContent =
    externalShowContentWarningContent ?? internalShowContentWarningContent;
  const setShowContentWarningContent =
    onToggleContentWarning ?? setInternalShowContentWarningContent;

  const navigate = useNavigate();

  // A long post is cut by CSS (line-clamp); the button shows only when the
  // cut hides something, which depends on the width and on pictures in it.
  const full = useContext(FullPostContext);
  const [expanded, setExpanded] = useState(false);
  const [isCut, setIsCut] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const folded = !full && !expanded;
  const covered = !!contentWarning && !showContentWarningContent;
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again when the text shows or changes
  useEffect(() => {
    const body = bodyRef.current;
    if (!body || !folded) return;
    const measure = () => setIsCut(body.scrollHeight > body.clientHeight + 4);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    return () => observer.disconnect();
  }, [folded, covered, content]);

  // Links into the community (#tags, @mentions) open without reloading the
  // page; other links, and clicks with a modifier, as usual.
  const openInApp = (event: MouseEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    const href =
      event.target instanceof Element
        ? event.target.closest("a")?.getAttribute("href")
        : null;
    if (!href?.startsWith("/") || href.startsWith("//")) return;
    event.preventDefault();
    navigate(href);
  };

  // Content Warning handling
  if (covered) {
    return (
      <div
        className={`${
          isReply ? "my-1" : "my-2"
        } bg-accent border border-border rounded-lg p-4 text-center`}
      >
        <div className="flex items-center justify-center gap-2 mb-3">
          <AlertTriangle className="h-5 w-5 text-warning" />
          <span
            className={`${isReply ? "text-xs" : "text-sm"} font-medium text-foreground`}
          >
            콘텐츠 경고
          </span>
        </div>
        <p
          className={`${isReply ? "text-xs" : "text-sm"} text-muted-foreground mb-3`}
        >
          {contentWarning}
        </p>
        <button
          type="button"
          onClick={() => setShowContentWarningContent(true)}
          className="inline-flex items-center gap-2 bg-primary hover:bg-primary/90 text-primary-foreground px-4 py-2 rounded-lg text-sm font-medium transition-colors shadow-sm"
        >
          <Eye className="h-4 w-4" />
          <span>콘텐츠 보기</span>
        </button>
      </div>
    );
  }

  return (
    <>
      {/* Only catches clicks on the links inside, which work by keyboard as they are. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: see above */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: see above */}
      <div
        ref={bodyRef}
        className={`${folded ? "line-clamp-8" : ""} prose dark:prose-invert ${
          isReply ? "prose-xs text-xs" : "prose-sm"
        } max-w-none text-foreground ${
          isReply ? "leading-tight" : "leading-normal"
        } ${isReply ? "my-1" : "my-2"}`}
        // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized html
        dangerouslySetInnerHTML={{ __html: md.render(content) }}
        onClick={openInApp}
      />
      {folded && isCut && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className={`${isReply ? "text-xs" : "text-sm"} font-medium text-primary hover:underline`}
        >
          더보기
        </button>
      )}

      {/* Show a small indicator if content warning was revealed */}
      {contentWarning && showContentWarningContent && (
        <div
          className={`${isReply ? "mt-1" : "mt-2"} flex items-center gap-1 text-muted-foreground`}
        >
          <AlertTriangle className="h-3 w-3" />
          <span className="text-xs">경고: {contentWarning}</span>
        </div>
      )}
    </>
  );
}
