"use client";

import { useStore } from "zustand";
import { AppState, appStore } from "@/lib/store/store-core";

export * from "@/lib/store/store-core";

export function useAppStore(): AppState;
export function useAppStore<T>(selector: (state: AppState) => T): T;
export function useAppStore<T>(selector?: (state: AppState) => T) {
  return useStore(appStore, (selector ?? ((s) => s)) as (state: AppState) => T);
}

useAppStore.getState = appStore.getState;
useAppStore.setState = appStore.setState;
useAppStore.subscribe = appStore.subscribe;
