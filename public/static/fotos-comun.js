// Compresión de fotos en el teléfono antes de subirlas (máximo 2 MB).
const MAX_BYTES = 2 * 1024 * 1024;

// Reduce la foto a 1600 px como máximo y la pasa a WebP (o JPEG si el teléfono no sabe hacer WebP).
export async function comprimir(archivo) {
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise((ok, mal) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => mal(new Error('No pudimos leer esa foto. Prueba con otra.'));
      i.src = url;
    });
    const escala = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * escala);
    c.height = Math.round(img.naturalHeight * escala);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    for (const [tipo, calidad] of [['image/webp', 0.8], ['image/jpeg', 0.8], ['image/jpeg', 0.6]]) {
      const b = await new Promise((ok) => c.toBlob(ok, tipo, calidad));
      if (b && b.size <= MAX_BYTES && (b.type === 'image/webp' || b.type === 'image/jpeg')) return b;
    }
    throw new Error('Esa foto es demasiado pesada. Prueba con otra.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

