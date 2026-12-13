import {
  generatePlayerToken,
  playerTokenStorageKey,
  validatePlayerToken,
} from "@/domain/room-join";

// In-memory cache keeps `getOrCreatePlayerToken` referentially stable for
// `useSyncExternalStore` even when both localStorage and sessionStorage are
// blocked (e.g. private browsing or strict managed browser policies).
const memoryTokens = new Map<string, string>();

export function getOrCreatePlayerToken(roomCode: string) {
  const key = playerTokenStorageKey(roomCode);
  const storedToken = readBestEffortToken(key);

  if (storedToken !== null) {
    memoryTokens.set(key, storedToken);
    return storedToken;
  }

  const cachedToken = memoryTokens.get(key);

  if (cachedToken !== undefined) {
    return cachedToken;
  }

  const token = createPlayerToken();
  memoryTokens.set(key, token);
  writeBestEffortToken(key, token);

  return token;
}

export function savePlayerToken(roomCode: string, playerToken: string) {
  const key = playerTokenStorageKey(roomCode);
  memoryTokens.set(key, playerToken);
  writeBestEffortToken(key, playerToken);
}

export function clearMemoryPlayerTokens() {
  memoryTokens.clear();
}

export function createPlayerToken() {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  let index = 0;

  return generatePlayerToken(() => {
    const byte = bytes[index];
    index += 1;

    if (byte === undefined) {
      throw new Error("Browser token generator exhausted its byte buffer.");
    }

    return byte;
  });
}

function readBestEffortToken(key: string): string | null {
  for (const storage of getAvailableStorages()) {
    try {
      const value = storage.getItem(key);
      const parsed = value ? validatePlayerToken(value) : null;

      if (parsed?.ok) {
        return parsed.value;
      }
    } catch {
      // Ignore blocked storage and try the next fallback.
    }
  }

  return null;
}

function writeBestEffortToken(key: string, token: string) {
  for (const storage of getAvailableStorages()) {
    try {
      storage.setItem(key, token);
      return;
    } catch {
      // Ignore blocked storage and try the next fallback.
    }
  }
}

function getAvailableStorages(): Storage[] {
  if (typeof window === "undefined") {
    return [];
  }

  const storages: Storage[] = [];

  for (const getter of [() => window.localStorage, () => window.sessionStorage]) {
    try {
      const storage = getter();

      if (storage) {
        storages.push(storage);
      }
    } catch {
      // Accessing window.localStorage / window.sessionStorage itself can throw
      // SecurityError in restricted browser environments.
    }
  }

  return storages;
}
