// Read the same hex stops used by the CSS legend once per canvas redraw.
export function canvasScale(styles: CSSStyleDeclaration, keys: [string, string, string]) {
  const stops = keys.map(key => {
    const rgb = Number.parseInt(styles.getPropertyValue("--relay-" + key).trim().slice(1), 16);
    return [rgb >> 16, (rgb >> 8) & 255, rgb & 255];
  });
  return (fraction: number) => {
    const offset = Math.max(0, Math.min(1, fraction)) * 2;
    const i = offset < 1 ? 0 : 1;
    return stops[i].map((v, channel) => Math.round(v + (stops[i + 1][channel] - v) * (offset - i)));
  };
}
