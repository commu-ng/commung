import { Eye } from "lucide-react";
import { cn } from "~/lib/utils";

/**
 * Tells members that the community's owner can read direct messages. Every
 * place that sends one shows this and sends `owner_notice: true` with it;
 * a message sent without stays closed to the owner.
 */
export function OwnerReadsNotice({ className }: { className?: string }) {
  return (
    <p
      className={cn(
        "flex items-start gap-1.5 text-xs text-muted-foreground",
        className,
      )}
    >
      <Eye className="mt-0.5 h-3 w-3 shrink-0" />
      커뮤 소유자는 멤버들이 주고받는 1:1 메시지를 읽을 수 있습니다.
    </p>
  );
}
