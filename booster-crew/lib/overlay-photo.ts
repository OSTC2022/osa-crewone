/**
 * 「사진에 붙이기」 · 「사진 배경」 공용 — 사진 파일 로드 (100% 클라이언트 · 서버 업로드 없음)
 *
 *  · EXIF 회전을 보정한다 — createImageBitmap({ imageOrientation: "from-image" }) 우선, 미지원이면 <img> 디코딩 폴백.
 *  · 일반 휴대폰 원본(12MP · 3000×4000 등)은 축소 없이 그대로 쓰고, 50MP/100MP 같은 초고화질만
 *    안전 한계(긴 변 4096px · 16MP)로 줄여 둔다 (fitPhotoLoadSize — lib/run-sticker-overlay.ts 와 같은 규칙).
 *  · 돌려주는 url 은 미리보기용 object URL 이고, 다 쓰면 release() + URL.revokeObjectURL 로 정리한다.
 */
import { fitPhotoLoadSize } from "@/lib/run-sticker-overlay";

export type LoadedOverlayPhoto = {
  /** EXIF 방향이 보정된 사진 소스 (ImageBitmap 우선, 미지원 시 HTMLImageElement) */
  bitmap: CanvasImageSource;
  width: number;
  height: number;
  /** 미리보기 <img> 용 object URL */
  url: string;
  release: () => void;
};

export async function loadOverlayPhoto(file: File): Promise<LoadedOverlayPhoto> {
  if (file.type && !file.type.startsWith("image/")) throw new Error("not an image");
  const url = URL.createObjectURL(file);
  let bitmap: CanvasImageSource | null = null;
  let width = 0;
  let height = 0;
  try {
    if (typeof createImageBitmap === "function") {
      let bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      const fit = fitPhotoLoadSize(bmp.width, bmp.height);
      if (fit) {
        try {
          const resized = await createImageBitmap(bmp, {
            resizeWidth: fit.width,
            resizeHeight: fit.height,
            resizeQuality: "high",
          });
          bmp.close();
          bmp = resized;
        } catch {
          // resize 옵션 미지원 — 원본 그대로 두고 출력 시 4096px/16MP 안전 상한으로 다시 줄인다
        }
      }
      if (bmp.width > 0 && bmp.height > 0) {
        bitmap = bmp;
        width = bmp.width;
        height = bmp.height;
      }
    }
  } catch {
    bitmap = null;
  }
  if (!bitmap) {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    width = img.naturalWidth;
    height = img.naturalHeight;
    if (!(width > 0) || !(height > 0)) {
      URL.revokeObjectURL(url);
      throw new Error("invalid image");
    }
    bitmap = img;
  }
  const source = bitmap;
  return {
    bitmap: source,
    width,
    height,
    url,
    release: () => {
      if (typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap) source.close();
    },
  };
}
