import type { Root, RootContent } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

const parser = unified().use(remarkParse).use(remarkGfm);

const SKIPPED = new Set(["code", "html", "image", "imageReference", "math", "yaml", "definition"]);
const BLOCKS = new Set([
  "paragraph",
  "heading",
  "listItem",
  "blockquote",
  "tableRow",
  "tableCell",
  "thematicBreak",
]);

/** Prose a reader would say aloud: fenced code, HTML, images, and math are left out. */
export function speakableMarkdownText(markdown: string): string {
  const parts: string[] = [];
  const visit = (node: Root | RootContent) => {
    if (SKIPPED.has(node.type)) return;
    if (node.type === "text" || node.type === "inlineCode") {
      parts.push(node.value);
      return;
    }
    if (node.type === "break") {
      parts.push(" ");
      return;
    }
    if ("children" in node) for (const child of node.children) visit(child);
    if (BLOCKS.has(node.type)) parts.push("\n");
  };
  visit(parser.parse(markdown));
  return speakableLines(parts.join(""));
}

/** One line per non-blank line, each ending in punctuation so it is read as a sentence. */
function speakableLines(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0)
    .map((line) => (/[.!?:;…]$/.test(line) ? line : `${line}.`))
    .join("\n");
}

const SENTENCE_END = /(?<=[.!?…])\s+(?=["'([]?[\p{Lu}\p{N}])/u;
const MAX_SENTENCE_LENGTH = 300;

/** Splits a long run at the last comma or space before the limit. */
function capLength(sentence: string): string[] {
  const parts: string[] = [];
  let rest = sentence;
  while (rest.length > MAX_SENTENCE_LENGTH) {
    const window = rest.slice(0, MAX_SENTENCE_LENGTH);
    const cut = Math.max(window.lastIndexOf(", ") + 1, window.lastIndexOf(" "));
    const at = cut > MAX_SENTENCE_LENGTH / 2 ? cut : MAX_SENTENCE_LENGTH;
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

function toSentences(text: string): string[] {
  return text
    .split("\n")
    .flatMap((line) => line.split(SENTENCE_END))
    .flatMap(capLength)
    .filter((sentence) => sentence.length > 0);
}

/** The reply as short sentences, the unit text-to-speech synthesizes and highlights. */
export function speakableSentences(markdown: string): string[] {
  return toSentences(speakableMarkdownText(markdown));
}

/** Plain text, such as a selection, as short sentences; it is read as written, not as Markdown. */
export function speakablePlainTextSentences(text: string): string[] {
  return toSentences(speakableLines(text));
}
