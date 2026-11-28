import { initialData } from "../data/initialData";
import type { StoreData } from "../types/inventory";
import { sanitizeStoreData } from "./workspaceBackup";

export const STORAGE_KEY = "stockroom-demo-v2";

export type StorageWriteResult = { ok: true } | { ok: false; error: string };

type StorageReader = Pick<Storage, "getItem">;
type StorageWriter = Pick<Storage, "setItem">;
type StorageRemover = Pick<Storage, "removeItem">;

function getDefaultStorage(): Storage | null {
  return typeof globalThis.localStorage !== "undefined" ? globalThis.localStorage : null;
}

export function createEmptyWorkspaceData(): StoreData {
  return {
    categories: [],
    products: [],
    movements: [],
    settings: { ...initialData.settings },
  };
}

export function loadWorkspaceFromStorage(
  storage: StorageReader | null = getDefaultStorage(),
): { data: StoreData; fromValidStorage: boolean } {
  if (!storage) {
    return { data: createEmptyWorkspaceData(), fromValidStorage: false };
  }
  try {
    const saved = storage.getItem(STORAGE_KEY);
    if (!saved) {
      return { data: createEmptyWorkspaceData(), fromValidStorage: false };
    }
    const parsed: unknown = JSON.parse(saved);
    return sanitizeStoreData(parsed);
  } catch {
    return { data: createEmptyWorkspaceData(), fromValidStorage: false };
  }
}

export function saveWorkspaceToStorage(
  data: StoreData,
  storage: StorageWriter | null = getDefaultStorage(),
): StorageWriteResult {
  if (!storage) {
    return { ok: true };
  }
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(data));
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof Error && err.message
        ? err.message
        : "Browser storage rejected saving workspace changes.";
    return {
      ok: false,
      error: `Unable to save workspace data locally (${message}).`,
    };
  }
}

export function clearWorkspaceStorage(
  storage: StorageRemover | null = getDefaultStorage(),
): StorageWriteResult {
  if (!storage) {
    return { ok: true };
  }
  try {
    storage.removeItem(STORAGE_KEY);
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof Error && err.message
        ? err.message
        : "Browser storage rejected clearing workspace data.";
    return {
      ok: false,
      error: `Unable to clear local workspace storage (${message}).`,
    };
  }
}

export interface WorkspaceRepository {
  load(): Promise<{ data: StoreData; fromValidStorage: boolean }>;
  save(data: StoreData): Promise<StorageWriteResult>;
  reset(): Promise<StorageWriteResult>;
}

export const localStorageWorkspaceRepository: WorkspaceRepository = {
  async load() {
    return loadWorkspaceFromStorage();
  },
  async save(data: StoreData) {
    return saveWorkspaceToStorage(data);
  },
  async reset() {
    return clearWorkspaceStorage();
  },
};
