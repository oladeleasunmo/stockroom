import { useEffect, useState } from "react";
import { isValidHttpAvatarUrl } from "@/lib/auth";
import { initials } from "@/lib/format";

export function UserAvatar({
  name,
  avatarUrl,
  previewObjectUrl = null,
  fallbackInitials = "U",
  className = "",
  alt = "",
}: {
  name: string;
  avatarUrl?: string | null;
  previewObjectUrl?: string | null;
  fallbackInitials?: string;
  className?: string;
  alt?: string;
}) {
  const normalizedPreviewUrl =
    typeof previewObjectUrl === "string" && previewObjectUrl.startsWith("blob:")
      ? previewObjectUrl
      : "";
  const normalizedUrl = isValidHttpAvatarUrl(avatarUrl) ? avatarUrl!.trim() : "";
  const displayUrl = normalizedPreviewUrl || normalizedUrl;
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [displayUrl]);

  const showImage = Boolean(displayUrl) && !imageFailed;
  const displayInitials = initials(name, fallbackInitials);

  return (
    <div className={className} aria-hidden={!alt || undefined}>
      {showImage ? (
        <img
          src={displayUrl}
          alt={alt}
          className="user-avatar-img"
          referrerPolicy="no-referrer"
          onError={() => setImageFailed(true)}
        />
      ) : (
        displayInitials
      )}
    </div>
  );
}
