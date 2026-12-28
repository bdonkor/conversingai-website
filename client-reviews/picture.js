/* Shrinks a chosen picture in the browser, so phone photos of any size work. Returns a data URL. */
window.shrinkPicture = async function (file, kind) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas'), x = c.getContext('2d');
    const W = img.naturalWidth, H = img.naturalHeight;
    if (kind === 'logo') {                      // whole logo, transparency kept
      const k = Math.min(1, 480 / W, 160 / H);
      c.width = Math.max(1, Math.round(W * k));
      c.height = Math.max(1, Math.round(H * k));
      x.drawImage(img, 0, 0, c.width, c.height);
      const png = c.toDataURL('image/png');
      if (png.length < 260000) return png;
      x.globalCompositeOperation = 'destination-over';
      x.fillStyle = '#fff';
      x.fillRect(0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.86);
    }
    c.width = c.height = 320;                   // a square; very wide or tall pictures are fitted whole
    x.fillStyle = '#fff';
    x.fillRect(0, 0, 320, 320);
    const whole = W / H > 1.9 || W / H < 0.5;
    const k = whole ? Math.min(320 / W, 320 / H) * 0.8 : Math.max(320 / W, 320 / H);
    x.drawImage(img, (320 - W * k) / 2, (320 - H * k) / 2, W * k, H * k);
    return c.toDataURL('image/jpeg', 0.86);
  } finally { URL.revokeObjectURL(url); }
};
