import { v2 as cloudinary, type UploadApiResponse } from "cloudinary";
import { env } from "../../config/env.js";
import { HttpError } from "../../lib/httpError.js";

export type StoredImage = { publicId: string; format: string };

export interface ImageStorage {
  upload(
    bytes: Buffer,
    format: "jpg" | "png",
    publicId: string,
  ): Promise<StoredImage>;
  signedUrl(image: StoredImage): string;
  remove(image: StoredImage): Promise<void>;
}

function configureCloudinary() {
  if (!env.CLOUDINARY_URL) return false;
  let credentials: URL;
  try {
    credentials = new URL(env.CLOUDINARY_URL);
  } catch {
    return false;
  }
  if (
    credentials.protocol !== "cloudinary:" ||
    !credentials.hostname ||
    !credentials.username ||
    !credentials.password
  ) {
    return false;
  }
  cloudinary.config({
    cloud_name: credentials.hostname,
    api_key: decodeURIComponent(credentials.username),
    api_secret: decodeURIComponent(credentials.password),
    secure: true,
  });
  return true;
}

export class CloudinaryImageStorage implements ImageStorage {
  private readonly configured = configureCloudinary();

  async upload(bytes: Buffer, format: "jpg" | "png", publicId: string) {
    this.assertConfigured();
    const response: UploadApiResponse = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          resource_type: "image",
          type: "authenticated",
          folder: "ims/items",
          public_id: publicId,
          overwrite: false,
          allowed_formats: ["jpg", "png"],
          format,
        },
        (error, result) => {
          if (error) reject(error);
          else if (!result)
            reject(new Error("Cloudinary returned no upload result"));
          else resolve(result);
        },
      );
      stream.end(bytes);
    });
    return { publicId: response.public_id, format: response.format };
  }

  signedUrl(image: StoredImage) {
    this.assertConfigured();
    return cloudinary.utils.private_download_url(image.publicId, image.format, {
      resource_type: "image",
      type: "authenticated",
      expires_at: Math.floor(Date.now() / 1000) + 5 * 60,
      attachment: false,
    });
  }

  async remove(image: StoredImage) {
    this.assertConfigured();
    await cloudinary.uploader.destroy(image.publicId, {
      resource_type: "image",
      type: "authenticated",
      invalidate: true,
    });
  }

  private assertConfigured() {
    if (!this.configured) {
      throw new HttpError(
        503,
        "uploads_not_configured",
        "Image uploads are not configured",
      );
    }
  }
}

export const cloudinaryImageStorage = new CloudinaryImageStorage();
