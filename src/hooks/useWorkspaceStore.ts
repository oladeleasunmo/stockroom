import { useCallback, useEffect, useRef, useState } from "react";
import {
  createEmptyWorkspaceData,
  loadWorkspaceFromStorage,
  localStorageWorkspaceRepository,
} from "@/lib/storage";
import { updateWorkspaceSettings } from "@/lib/workspaceMutations";
import type { Settings, StoreData } from "@/types/inventory";

export function useWorkspaceStore(onStorageError?: (message: string) => void) {
  const loadedFromStorageRef = useRef(false);
  const isFirstWriteRef = useRef(true);
  const skipNextWriteRef = useRef(false);
  const onStorageErrorRef = useRef(onStorageError);
  onStorageErrorRef.current = onStorageError;

  const [data, setData] = useState<StoreData>(() => {
    const loaded = loadWorkspaceFromStorage();
    loadedFromStorageRef.current = loaded.fromValidStorage;
    return loaded.data;
  });

  useEffect(() => {
    if (isFirstWriteRef.current) {
      isFirstWriteRef.current = false;
      if (loadedFromStorageRef.current) return;
    }
    if (skipNextWriteRef.current) {
      skipNextWriteRef.current = false;
      return;
    }
    void localStorageWorkspaceRepository.save(data).then((result) => {
      if (!result.ok) {
        onStorageErrorRef.current?.(result.error);
      }
    });
  }, [data]);

  const saveSettings = useCallback((settings: Settings) => {
    setData((current) => updateWorkspaceSettings(current, settings));
  }, []);

  const importWorkspace = useCallback((nextData: StoreData) => {
    setData(nextData);
  }, []);

  const resetWorkspace = useCallback(() => {
    skipNextWriteRef.current = true;
    void localStorageWorkspaceRepository.reset().then((result) => {
      if (!result.ok) {
        onStorageErrorRef.current?.(result.error);
      }
    });
    setData(createEmptyWorkspaceData());
  }, []);

  return {
    data,
    setData,
    saveSettings,
    importWorkspace,
    resetWorkspace,
  };
}
