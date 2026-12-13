import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearMemoryPlayerTokens, getOrCreatePlayerToken, savePlayerToken } from "./room-session";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();

  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

function createThrowingStorage(): Storage {
  const fail = () => {
    throw new Error("SecurityError: storage is blocked");
  };

  return {
    length: 0,
    clear: fail,
    getItem: fail,
    key: fail,
    removeItem: fail,
    setItem: fail,
  };
}

describe("room session token storage", () => {
  beforeEach(() => {
    clearMemoryPlayerTokens();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearMemoryPlayerTokens();
  });

  it("persists and reuses tokens in localStorage when available", () => {
    const localStorage = createMemoryStorage();
    const sessionStorage = createMemoryStorage();
    vi.stubGlobal("window", { localStorage, sessionStorage });

    const created = getOrCreatePlayerToken("F7K2");
    clearMemoryPlayerTokens();

    expect(getOrCreatePlayerToken("f7k2")).toBe(created);
  });

  it("falls back to sessionStorage when localStorage throws", () => {
    const sessionStorage = createMemoryStorage();
    vi.stubGlobal("window", {
      localStorage: createThrowingStorage(),
      sessionStorage,
    });

    const created = getOrCreatePlayerToken("F7K2");
    clearMemoryPlayerTokens();

    expect(getOrCreatePlayerToken("F7K2")).toBe(created);
  });

  it("returns a stable cached token in memory when all browser storage is blocked", () => {
    vi.stubGlobal("window", {
      get localStorage() {
        throw new Error("SecurityError");
      },
      get sessionStorage() {
        throw new Error("SecurityError");
      },
    });

    const first = getOrCreatePlayerToken("F7K2");
    const second = getOrCreatePlayerToken("F7K2");

    expect(second).toBe(first);

    const saved = "a1b2c3d4e5f6a1b2c3d4e5f6";
    savePlayerToken("F7K2", saved);
    expect(getOrCreatePlayerToken("F7K2")).toBe(saved);
  });
});
