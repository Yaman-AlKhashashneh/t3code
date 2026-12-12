import { describe, expect, it } from "vite-plus/test";

import {
  speakableMarkdownText,
  speakablePlainTextSentences,
  speakableSentences,
} from "./markdownSpeech.ts";

describe("speakableMarkdownText", () => {
  it("drops fenced code but keeps prose and inline code", () => {
    expect(
      speakableMarkdownText(
        "Run `vp i` first.\n\n```sh\nvp i\nvp run dev\n```\n\nThen open the **app**",
      ),
    ).toBe("Run vp i first.\nThen open the app.");
  });

  it("reads link text, headings, and list items as separate sentences", () => {
    expect(
      speakableMarkdownText("# Summary\n\n- Fixed [the bug](https://x.test)\n- Added tests"),
    ).toBe("Summary.\nFixed the bug.\nAdded tests.");
  });

  it("skips images and raw HTML", () => {
    expect(speakableMarkdownText("![chart](a.png)\n\n<div>hi</div>\n\nDone!")).toBe("Done!");
  });
});

describe("speakableSentences", () => {
  it("splits prose into sentences and keeps abbreviations and decimals together", () => {
    expect(
      speakableSentences("Version 2.5 is out. It fixes e.g. the crash! Try it now?\n\n- One item"),
    ).toEqual(["Version 2.5 is out.", "It fixes e.g. the crash!", "Try it now?", "One item."]);
  });

  it("caps very long sentences at a comma or space", () => {
    const long = `${"word ".repeat(80)}end.`;
    const parts = speakableSentences(long);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((part) => part.length <= 300)).toBe(true);
    expect(parts.join(" ")).toBe(long.trim());
  });
});

describe("speakablePlainTextSentences", () => {
  it("reads selected text as written, including Markdown-like characters", () => {
    expect(speakablePlainTextSentences("# not a heading\n\n  Use *args here. Then stop  ")).toEqual(
      ["# not a heading.", "Use *args here.", "Then stop."],
    );
  });
});
