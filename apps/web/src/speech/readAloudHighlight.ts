const HIGHLIGHT = "t3-read-aloud";

// A reply can render across several timeline rows; each content block carries its message id.
const READ_ALOUD_MESSAGE_ATTRIBUTE = "data-read-aloud-message";

let searchFrom: { key: string; offset: number } | null = null;

function collapse(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

/** The reply's visible text with whitespace collapsed, and where each character came from. */
function readText(key: string) {
  const chars: { node: Text; offset: number }[] = [];
  let text = "";
  const containers = document.querySelectorAll(
    `[${READ_ALOUD_MESSAGE_ATTRIBUTE}="${CSS.escape(key)}"]`,
  );
  for (const container of containers) {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    for (
      let node = walker.nextNode() as Text | null;
      node;
      node = walker.nextNode() as Text | null
    ) {
      for (let offset = 0; offset < node.data.length; offset++) {
        let char = node.data[offset]!;
        if (/\s/.test(char)) {
          if (text.length === 0 || text.endsWith(" ")) continue;
          char = " ";
        }
        text += char;
        chars.push({ node, offset });
      }
    }
    if (!text.endsWith(" ")) {
      text += " ";
      chars.push(chars.at(-1)!);
    }
  }
  return { text, chars };
}

/** Marks the sentence being read; quietly does nothing when the reply is scrolled away. */
export function highlightReadAloudSentence(key: string, sentence: string) {
  if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
  const { text, chars } = readText(key);
  const from = searchFrom?.key === key ? searchFrom.offset : 0;
  const target = collapse(sentence);
  // Sentences gain a period when a heading or list item has none.
  const candidates = [target, target.replace(/[.!?:;…]$/, "")];
  let start = -1;
  let length = 0;
  for (const candidate of candidates) {
    if (!candidate) continue;
    start = text.indexOf(candidate, from);
    if (start < 0) start = text.indexOf(candidate);
    if (start >= 0) {
      length = candidate.length;
      break;
    }
  }
  if (start < 0 || chars.length === 0) return clearReadAloudHighlight();
  const first = chars[start]!;
  const last = chars[Math.min(start + length, chars.length) - 1]!;
  const range = document.createRange();
  range.setStart(first.node, first.offset);
  range.setEnd(last.node, last.offset + 1);
  CSS.highlights.set(HIGHLIGHT, new Highlight(range));
  searchFrom = { key, offset: start + length };
}

export function clearReadAloudHighlight() {
  searchFrom = null;
  if (typeof CSS !== "undefined" && "highlights" in CSS) CSS.highlights.delete(HIGHLIGHT);
}
