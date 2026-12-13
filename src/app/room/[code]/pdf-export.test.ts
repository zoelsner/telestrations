import { afterEach, describe, expect, it, vi } from "vitest";

import { createRevealPdf, type RevealPdfData } from "./pdf-export";

// Valid 1x1 transparent PNG.
const ONE_BY_ONE_PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    "base64",
  ),
);

function buildSampleReveal(overrides?: Partial<RevealPdfData>): RevealPdfData {
  return {
    chains: [
      {
        entries: [
          {
            authorName: "Maya 🎨",
            id: "e1",
            text: "A “rocket” — with café & emoji 🚀🔥\nand a second line",
            turn: 0,
            type: "prompt",
          },
          {
            authorName: "Alex",
            id: "e2",
            imageUrl: "https://example.test/drawing-1.png",
            turn: 1,
            type: "drawing",
          },
          {
            authorName: "Sam",
            id: "e3",
            text: "SuperLongUnbrokenWordWithoutAnySpacesWhatsoeverRepeatedRepeatedRepeatedRepeatedRepeated1234567890",
            turn: 2,
            type: "guess",
          },
        ],
        order: 0,
        ownerName: "Maya 🎨",
      },
    ],
    players: [
      { displayName: "Maya 🎨", isHost: true, order: 0 },
      { displayName: "Alex", isHost: false, order: 1 },
      { displayName: "Sam", isHost: false, order: 2 },
    ],
    room: {
      code: "F7K2",
      revealedAt: Date.UTC(2026, 8, 10),
      settings: {
        drawingSeconds: 90,
        guessingSeconds: 60,
        promptMode: "player-written",
      },
    },
    ...overrides,
  };
}

describe("reveal PDF export", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("generates a valid PDF even with emojis, non-WinAnsi Unicode, newlines, and long unbroken words", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(ONE_BY_ONE_PNG, { status: 200 })),
    );

    const { bytes, fileName } = await createRevealPdf(buildSampleReveal());

    expect(fileName).toBe("telestrations-F7K2-2026-09-10.pdf");
    expect(bytes.byteLength).toBeGreaterThan(500);
    // PDF header magic bytes "%PDF-"
    expect(Buffer.from(bytes.slice(0, 5)).toString("ascii")).toBe("%PDF-");
  });

  it("prefetches drawing images concurrently instead of strictly sequentially", async () => {
    let inFlight = 0;
    let peakInFlight = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        inFlight += 1;
        peakInFlight = Math.max(peakInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 15));
        inFlight -= 1;
        return new Response(ONE_BY_ONE_PNG, { status: 200 });
      }),
    );

    const reveal = buildSampleReveal({
      chains: [0, 1, 2].map((order) => ({
        entries: [
          {
            authorName: `Player ${order}`,
            id: `d-${order}`,
            imageUrl: `https://example.test/drawing-${order}.png`,
            turn: 1,
            type: "drawing",
          },
        ],
        order,
        ownerName: `Player ${order}`,
      })),
    });

    await createRevealPdf(reveal);

    expect(peakInFlight).toBeGreaterThan(1);
  });
});
