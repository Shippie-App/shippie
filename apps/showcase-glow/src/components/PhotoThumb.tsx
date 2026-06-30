import { useEffect, useState } from 'react';
import { getPhotoUrl } from '../lib/files.ts';
import type { ProgressPhoto } from '../db/schema.ts';

export function PhotoThumb({ photo }: { photo: ProgressPhoto }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let created: string | null = null;
    void getPhotoUrl(photo.file_key).then((u) => {
      if (!alive) return;
      setUrl(u);
      if (u && u.startsWith('blob:')) created = u;
    });
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [photo.file_key]);

  return (
    <div className="photo-thumb">
      {url && <img src={url} alt={`Week ${photo.week ?? ''}`} />}
      <span className="photo-thumb__tag">W{photo.week ?? '?'}</span>
    </div>
  );
}
