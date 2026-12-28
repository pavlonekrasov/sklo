/** How bright `clip` of the page is on average, 0..255. */
export async function brightness(page, clip) {
  const png = (await page.screenshot({ clip })).toString("base64");
  return page.evaluate(async (png) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const { width, height } = image;
    const ctx = Object.assign(document.createElement("canvas"), { width, height }).getContext("2d");
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, width, height);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    return sum / (width * height);
  }, png);
}

/**
 * The largest difference between two screenshots of the same place, 0..255, over squares of `size` px. Text that
 * is a little softer in one is none, and neither is what lies a pixel higher or lower: browsers round differently.
 */
export async function apart(page, one, other, size = 10) {
  const pngs = [one, other].map((png) => png.toString("base64"));
  return page.evaluate(
    async ({ pngs, size }) => {
      const [a, b] = await Promise.all(
        pngs.map(async (png) => {
          const image = new Image();
          image.src = `data:image/png;base64,${png}`;
          await image.decode();
          const { width, height } = image;
          const ctx = Object.assign(document.createElement("canvas"), { width, height }).getContext("2d");
          ctx.drawImage(image, 0, 0);
          return ctx.getImageData(0, 0, width, height);
        }),
      );
      const square = ({ data, width }, x, y) => {
        let sum = 0;
        for (let v = y; v < y + size; v++) {
          for (let u = x; u < x + size; u++) {
            const i = 4 * (v * width + u);
            sum += data[i] + data[i + 1] + data[i + 2];
          }
        }
        return sum / (3 * size * size);
      };
      let most = { by: 0, x: 0, y: 0 };
      for (let y = 1; y + size < a.height; y += size) {
        for (let x = 0; x + size <= a.width; x += size) {
          const here = square(a, x, y);
          const by = Math.min(...[-1, 0, 1].map((shift) => Math.abs(here - square(b, x, y + shift))));
          if (by > most.by) most = { by: +by.toFixed(1), x, y };
        }
      }
      return most;
    },
    { pngs, size },
  );
}
