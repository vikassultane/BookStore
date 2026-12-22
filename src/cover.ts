// Resize and re-encode locally so the submitted thumbnail contains no camera metadata.
export async function compress(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10000000)
    throw Error('Choose a JPG, PNG or WebP image up to 10 MB.')
  const image = await createImageBitmap(file).catch(() => {
    throw Error('This image could not be opened. Choose a different cover.')
  })
  const canvas = document.createElement('canvas')
  try {
    const scale = Math.min(440 / image.width, 660 / image.height, 1)
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  } finally {
    image.close()
  }
  return encodeCover(canvas)
}

export async function encodeCover(canvas: HTMLCanvasElement) {
  let fallback: ImageData | undefined
  for (const quality of [0.82, 0.67, 0.52, 0.38]) {
    let result = fallback ? '' : canvas.toDataURL('image/webp', quality)
    // Some browsers can display WebP but only export PNG and JPEG from a canvas.
    if (!result.startsWith('data:image/webp;')) {
      const { default: encode } = await import('@jsquash/webp/encode.js')
      fallback ??= canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
      const bytes = new Uint8Array(await encode(fallback, { quality: Math.round(quality * 100) }))
      if (bytes.byteLength > 142480) continue
      let buffer = ''
      for (const byte of bytes) buffer += String.fromCharCode(byte)
      result = 'data:image/webp;base64,' + btoa(buffer)
    }
    if (result.length < 190000) return result
  }
  throw Error('Choose a smaller cover image.')
}
