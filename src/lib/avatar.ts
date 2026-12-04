import { supabase } from "@/lib/supabase";

const AVATAR_BUCKET = "avatars";

function getAvatarStoragePath(userId: string): string {
  return `${userId}/avatar.jpg`;
}

/**
 * Resizes and center-crops an image File to a square JPEG Blob using an HTML canvas.
 */
export function fileToAvatarBlob(file: File, maxSize = 256): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("Selected file must be an image"));
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);

      const canvas = document.createElement("canvas");
      const width = img.width;
      const height = img.height;

      const minDim = Math.min(width, height);
      const startX = (width - minDim) / 2;
      const startY = (height - minDim) / 2;

      const targetSize = Math.min(maxSize, minDim);
      canvas.width = targetSize;
      canvas.height = targetSize;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Failed to initialize image canvas"));
        return;
      }

      ctx.drawImage(
        img,
        startX,
        startY,
        minDim,
        minDim,
        0,
        0,
        targetSize,
        targetSize
      );

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error("Failed to encode image"));
            return;
          }
          resolve(blob);
        },
        "image/jpeg",
        0.85
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Failed to load image"));
    };

    img.src = objectUrl;
  });
}

/**
 * Uploads the user's avatar JPEG to Supabase Storage and saves the public URL
 * on public.profiles (and auth user metadata).
 */
export async function uploadUserAvatar(blob: Blob, userId: string): Promise<string> {
  const path = getAvatarStoragePath(userId);

  const { error: uploadError } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, blob, {
      upsert: true,
      contentType: "image/jpeg",
    });

  if (uploadError) {
    throw uploadError;
  }

  const { data } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path);
  const publicUrl = `${data.publicUrl}?t=${Date.now()}`;

  const { error: profileError } = await supabase
    .from("profiles")
    .update({ avatar_url: publicUrl })
    .eq("id", userId);

  if (profileError) {
    throw profileError;
  }

  await supabase.auth.updateUser({
    data: { avatar_url: publicUrl },
  });

  return publicUrl;
}

/**
 * Deletes the user's avatar from Supabase Storage and clears avatar_url
 * on public.profiles (and auth user metadata).
 */
export async function removeUserAvatar(userId: string): Promise<void> {
  const path = getAvatarStoragePath(userId);

  const { error: storageError } = await supabase.storage
    .from(AVATAR_BUCKET)
    .remove([path]);

  if (storageError) {
    throw storageError;
  }

  const { error: profileError } = await supabase
    .from("profiles")
    .update({ avatar_url: null })
    .eq("id", userId);

  if (profileError) {
    throw profileError;
  }

  await supabase.auth.updateUser({
    data: { avatar_url: "" },
  });
}
