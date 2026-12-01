import { API_BASE, api } from '../api/client';
import { safeFileName } from './format';

/**
 * An image reference stored in the workspace is one of:
 *   /api/media/<user>/<file>   an edited picture saved on the server
 *   https://…cdninstagram.com  an original, shown through the caching proxy
 *   data: / blob:              legacy edited pictures stored inline
 */
export function imageSrc(source) {
  if (!source) return '';
  if (source.startsWith('data:') || source.startsWith('blob:')) return source;
  if (source.startsWith('/api/media/')) return `${API_BASE}${source}`;
  return `${API_BASE}/api/image?url=${encodeURIComponent(source)}`;
}

export function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const src = imageSrc(source);
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      image.crossOrigin = 'anonymous';
    }
    image.onload = () => resolve(image);
    image.onerror = () =>
      reject(new Error(
        'This image could not be loaded. Its Instagram link may have expired — fetch the post again.'
      ));
    image.src = src;
  });
}

/** Crops an image in the browser and returns a JPEG blob. */
export async function cropToBlob(source, area) {
  const image = await loadImage(source);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(area.width);
  canvas.height = Math.round(area.height);

  const context = canvas.getContext('2d');
  if (!context) throw new Error('Your browser could not start the crop editor.');

  context.drawImage(
    image,
    area.x, area.y, area.width, area.height,
    0, 0, canvas.width, canvas.height
  );

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error('The image could not be cropped.')),
      'image/jpeg',
      0.92
    );
  });
}

/** Saves an edited picture on the server and returns its reference. */
export async function uploadImage(blob) {
  const { path } = await api('/api/media', { method: 'POST', blob });
  return path;
}

async function fetchBlob(source) {
  const response = await fetch(imageSrc(source));
  if (!response.ok) throw new Error('An image could not be downloaded.');
  return response.blob();
}

const extensionOf = (blob) =>
  blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';

function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function downloadImage(source, name) {
  const blob = await fetchBlob(source);
  saveBlob(blob, `${safeFileName(name)}.${extensionOf(blob)}`);
}

const postLabel = (post) =>
  safeFileName(
    `${post.sourceAccountUsername || post.username || 'post'}-${
      post.shortCode || String(post.originalPostId || post.id).split('::').pop()
    }`
  );

/**
 * Downloads one or many posts as a single ZIP. Each post gets a folder
 * with its numbered images and a caption.txt. Returns how many images
 * could not be fetched.
 */
export async function downloadPostsZip(posts, zipName, onProgress) {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const total = posts.reduce((sum, post) => sum + (post.images?.length || 0), 0);
  let done = 0;
  let failed = 0;
  const used = new Set();

  for (const post of posts) {
    let label = postLabel(post);
    while (used.has(label)) label += '-2';
    used.add(label);

    const folder = posts.length > 1 ? zip.folder(label) : zip;
    folder.file('caption.txt', post.caption || '');

    for (const [index, source] of (post.images || []).entries()) {
      try {
        const blob = await fetchBlob(source);
        folder.file(
          `${label}-${String(index + 1).padStart(2, '0')}.${extensionOf(blob)}`,
          blob
        );
      } catch {
        failed += 1;
      }
      done += 1;
      onProgress?.(done, total);
    }
  }

  if (failed === total && total > 0) {
    throw new Error('None of the images could be downloaded.');
  }

  saveBlob(
    await zip.generateAsync({ type: 'blob' }),
    `${safeFileName(zipName)}.zip`
  );
  return failed;
}
