import { Edit, Flag, Megaphone, Pin, Shield, Trash2 } from "lucide-react";
import { Link } from "react-router";
import { FeaturedBadge } from "~/components/badges";
import { ProfileAvatar } from "~/components/profile-avatar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/components/ui/alert-dialog";
import { PostEditHistory } from "./PostEditHistory";

interface PostAuthor {
  id: string;
  username: string;
  name: string;
  profile_picture_url?: string | null;
}

interface PostCardHeaderProps {
  postId: string;
  author: PostAuthor;
  createdAt: string | null;
  updatedAt?: string | null;
  isAnnouncement?: boolean;
  isPinned?: boolean;
  isReply?: boolean;
  currentProfileId?: string;
  isModerator?: boolean;
  isOwner?: boolean;
  onDelete: () => void;
  onEdit?: () => void;
  onReport?: () => void;
  size?: "sm" | "md";
}

export function PostCardHeader({
  postId,
  author,
  createdAt,
  updatedAt,
  isAnnouncement = false,
  isPinned = false,
  isReply = false,
  currentProfileId,
  isModerator = false,
  isOwner = false,
  onDelete,
  onEdit,
  onReport,
  size: _size = "md",
}: PostCardHeaderProps) {
  const canDelete =
    (currentProfileId && author.id === currentProfileId) || isModerator;
  const isOwnPost = currentProfileId && author.id === currentProfileId;
  // Allow editing own posts. For announcements, only owners can edit.
  const canEdit = isOwnPost && (!isAnnouncement || isOwner) && onEdit;
  const canReport = currentProfileId && !isOwnPost && onReport;
  const isEdited =
    updatedAt && createdAt && new Date(updatedAt) > new Date(createdAt);

  return (
    <div
      className={`flex items-center justify-between ${
        isReply ? "mb-1" : "mb-3"
      }`}
    >
      <div className="flex items-center gap-3">
        {/* Reply indicator */}
        {isReply && (
          <div className="flex items-center text-muted-foreground">
            <span className="text-xs">↳</span>
          </div>
        )}
        <Link to={`/@${author.username}`} className="block">
          <ProfileAvatar
            profilePictureUrl={author.profile_picture_url}
            name={author.name}
            username={author.username}
            profileId={author.id}
            size={isReply ? "sm" : "md"}
            showOnlineStatus={true}
          />
        </Link>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Link to={`/@${author.username}`} className="hover:underline">
              <span
                className={`${isReply ? "text-xs" : "text-sm"} font-${
                  isReply ? "medium" : "semibold"
                } text-foreground`}
              >
                {author.name}
              </span>
            </Link>
            <Link to={`/@${author.username}`} className="hover:underline">
              <span
                className={`${isReply ? "text-xs" : "text-xs"} text-muted-foreground`}
              >
                @{author.username}
              </span>
            </Link>
            <FeaturedBadge profileId={author.id} />
            {isAnnouncement && (
              <div className="flex items-center gap-1 bg-butter/40 text-butter-ink dark:bg-butter/25 px-2.5 py-0.5 rounded-full text-xs font-semibold">
                <Megaphone className="h-3 w-3" />
                <span>공지사항</span>
              </div>
            )}
            {isPinned && (
              <div className="flex items-center gap-1 bg-lilac/40 text-lilac-ink dark:bg-lilac/25 px-2.5 py-0.5 rounded-full text-xs font-semibold">
                <Pin className="h-3 w-3" />
                <span>고정됨</span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Link
              to={`/@${author.username}/${postId}`}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              {createdAt ? new Date(createdAt).toLocaleString() : ""}
            </Link>
            {isEdited && updatedAt && (
              <PostEditHistory postId={postId} updatedAt={updatedAt} />
            )}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1">
        {canReport && (
          <button
            type="button"
            onClick={onReport}
            className="text-muted-foreground hover:text-destructive p-2 rounded-full hover:bg-destructive/10 transition-colors"
            title="게시물 신고"
          >
            <Flag className="h-4 w-4" />
          </button>
        )}
        {canEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="text-muted-foreground hover:text-primary p-2 rounded-full hover:bg-primary/10 transition-colors"
            title="게시물 수정"
          >
            <Edit className="h-4 w-4" />
          </button>
        )}
        {canDelete && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <button
                type="button"
                className="text-muted-foreground hover:text-destructive p-2 rounded-full hover:bg-destructive/10 transition-colors"
                title={isOwnPost ? "게시물 삭제" : "모더레이션 삭제"}
              >
                {isOwnPost ? (
                  <Trash2 className="h-4 w-4" />
                ) : (
                  <Shield className="h-4 w-4" />
                )}
              </button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>게시물 삭제</AlertDialogTitle>
                <AlertDialogDescription>
                  이 게시물을 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>취소</AlertDialogCancel>
                <AlertDialogAction
                  onClick={onDelete}
                  className="bg-destructive text-white hover:bg-destructive/90"
                >
                  삭제
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
    </div>
  );
}
