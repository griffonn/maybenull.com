// What the sandbox gets back from liteparse(): LiteParse's result, cut down to plain
// numbers and strings. Coordinates are in PDF points from the top left of the page.
const round = (n) => Math.round(n * 10) / 10;

export function toDocument(parsed) {
  return {
    total_pages: parsed.totalPages,
    pages: parsed.pages.map((p) => ({
      number: p.pageNum,
      width: round(p.width),
      height: round(p.height),
      text: p.text,
      items: p.textItems.map((i) => ({
        text: i.text,
        x: round(i.x),
        y: round(i.y),
        width: round(i.width),
        height: round(i.height),
        size: round(i.fontSize ?? i.height),
      })),
    })),
  };
}
