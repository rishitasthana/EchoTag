import { useState, useEffect } from 'react'
import { fetchChapterThumbnailBlobUrl, getSharedThumbnailUrl } from '../api/client'

export interface AuthorizedImageProps {
  jobId: string
  chapterId: string
  shareToken?: string | null
  alt: string
  className?: string
  onUnavailable?: () => void
}

/**
 * Renders chapter thumbnails using either a public `share_token` URL or a
 * Bearer-authenticated `fetch`/Blob request (no JWT or stream token in `<img>` URLs).
 */
export function AuthorizedImage({
  jobId,
  chapterId,
  shareToken = null,
  alt,
  className = '',
  onUnavailable,
}: AuthorizedImageProps) {
  const [src, setSrc] = useState<string | null>(() =>
    shareToken ? getSharedThumbnailUrl(jobId, chapterId, shareToken) : null
  )
  const [failed, setFailed] = useState<boolean>(false)

  useEffect(() => {
    setFailed(false)
    if (shareToken) {
      setSrc(getSharedThumbnailUrl(jobId, chapterId, shareToken))
      return
    }
    if (!jobId || !chapterId) {
      setSrc(null)
      return
    }
    let cancelled = false
    let createdUrl: string | null = null

    void fetchChapterThumbnailBlobUrl(jobId, chapterId)
      .then((blobUrl) => {
        if (cancelled) {
          if (blobUrl) URL.revokeObjectURL(blobUrl)
          return
        }
        createdUrl = blobUrl
        setSrc(blobUrl)
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true)
          onUnavailable?.()
        }
      })

    return () => {
      cancelled = true
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl)
      }
    }
  }, [jobId, chapterId, shareToken, onUnavailable])

  if (failed || !src) return null

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => {
        setFailed(true)
        onUnavailable?.()
      }}
      className={className}
    />
  )
}
