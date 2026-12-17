/**
 * 098 — Convierte cualquier imagen (png, jpg, webp, gif) en un sticker que
 * WhatsApp acepta: WebP de 512×512, centrada sobre fondo transparente y de
 * máx. 100 KB. Corre en el navegador (canvas), sin librerías en el servidor.
 */
export async function aSticker(archivo: File): Promise<Blob> {
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, mal) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => mal(new Error("No se pudo leer la imagen"));
      i.src = url;
    });
    const lado = 512;
    const canvas = document.createElement("canvas");
    canvas.width = lado;
    canvas.height = lado;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("El navegador no deja dibujar la imagen");
    // Margen de 16 px como en los stickers de WhatsApp.
    const caja = lado - 32;
    const escala = Math.min(caja / img.naturalWidth, caja / img.naturalHeight);
    const w = Math.round(img.naturalWidth * escala);
    const h = Math.round(img.naturalHeight * escala);
    ctx.drawImage(img, (lado - w) / 2, (lado - h) / 2, w, h);
    for (const calidad of [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3]) {
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/webp", calidad));
      if (!blob || blob.type !== "image/webp") {
        throw new Error("Este navegador no sabe crear WebP: súbelo desde Chrome o Edge");
      }
      if (blob.size <= 100 * 1024) return blob;
    }
    throw new Error("La imagen es muy pesada para sticker aun comprimida: prueba con una más sencilla");
  } finally {
    URL.revokeObjectURL(url);
  }
}
