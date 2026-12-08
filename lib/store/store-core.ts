import { createStore } from "zustand/vanilla";
import { DEMO_USERS, ReportPreset, ReportType, Role } from "@/lib/types";

export interface ProductFilterState {
  search: string;
  category: string;
  status: string;
  tier: string;
  sortBy: "name" | "price_asc" | "price_desc" | "rating" | "stock";
}

export interface PaymentFilterState {
  status: string;
  method: string;
  gateway: string;
  search: string;
}

export interface ReportDraftState {
  title: string;
  type: ReportType;
  preset: ReportPreset;
  dateRangeStart: string;
  dateRangeEnd: string;
  region: string;
  category: string;
}

export type FaultType =
  | "none"
  | "transient_once"
  | "transient_always"
  | "invalid_param"
  | "precondition_failed"
  | "permission_denied"
  | "postcondition_failed";

export interface FaultInjectionConfig {
  enabled: boolean;
  targetStepIndex: number;
  faultType: FaultType;
}

export type AgentHighlightKey =
  | "navigation"
  | "productFilters"
  | "selectedProductIds"
  | "paymentFilters"
  | "inspectedPaymentCode"
  | "reportDraft"
  | "activeReportId";

export interface UiStateSnapshot {
  role: Role;
  currentRoute: string;
  productFilters: ProductFilterState;
  selectedProductIds: string[];
  selectedProductSkus?: string[];
  paymentFilters: PaymentFilterState;
  inspectedPaymentCode: string | null;
  activeReportId: string | null;
  reportDraft: ReportDraftState;
}

export interface AppState extends UiStateSnapshot {
  setRole: (role: Role) => void;

  pendingNavigation: string | null;
  setCurrentRoute: (route: string) => void;
  requestNavigation: (route: string) => void;
  clearPendingNavigation: () => void;

  setProductFilters: (patch: Partial<ProductFilterState>) => void;
  resetProductFilters: () => void;
  toggleProductSelection: (id: string) => void;
  setSelectedProductIds: (ids: string[], skus?: string[]) => void;
  clearSelectedProducts: () => void;

  setPaymentFilters: (patch: Partial<PaymentFilterState>) => void;
  resetPaymentFilters: () => void;
  setInspectedPaymentCode: (code: string | null) => void;

  setReportDraft: (patch: Partial<ReportDraftState>) => void;
  setActiveReportId: (id: string | null) => void;

  faultInjection: FaultInjectionConfig;
  setFaultInjection: (patch: Partial<FaultInjectionConfig>) => void;
  resetFaultInjection: () => void;

  commandBarOpen: boolean;
  setCommandBarOpen: (open: boolean) => void;
  workflowDrawerOpen: boolean;
  setWorkflowDrawerOpen: (open: boolean) => void;
  confirmMode: boolean;
  setConfirmMode: (confirm: boolean) => void;
  intentQuery: string;
  setIntentQuery: (query: string) => void;
  lastWorkflowUndoSnapshot: UiStateSnapshot | null;
  setLastWorkflowUndoSnapshot: (snapshot: UiStateSnapshot | null) => void;
  agentChangedKeys: AgentHighlightKey[];
  setAgentChangedKeys: (keys: AgentHighlightKey[]) => void;
  clearAgentChangedKeys: () => void;
  lastWorkflowCompletedAt: number;
  bumpWorkflowCompletedAt: () => void;
  applyAgentStateUpdate: (before: UiStateSnapshot, after: UiStateSnapshot) => void;

  getSnapshot: () => UiStateSnapshot;
  restoreSnapshot: (snapshot: UiStateSnapshot) => void;
  resetAllUiState: () => void;

  getCurrentUser: () => (typeof DEMO_USERS)[Role];
}

export const defaultProductFilters: ProductFilterState = {
  search: "",
  category: "all",
  status: "all",
  tier: "all",
  sortBy: "name",
};

export const defaultPaymentFilters: PaymentFilterState = {
  status: "all",
  method: "all",
  gateway: "all",
  search: "",
};

export const defaultReportDraft: ReportDraftState = {
  title: "",
  type: "revenue_summary",
  preset: "last_month",
  dateRangeStart: "",
  dateRangeEnd: "",
  region: "ALL",
  category: "ALL",
};

export const defaultFaultInjection: FaultInjectionConfig = {
  enabled: false,
  targetStepIndex: 2,
  faultType: "none",
};

function computeChangedKeys(
  before: UiStateSnapshot,
  after: UiStateSnapshot
): AgentHighlightKey[] {
  const keys: AgentHighlightKey[] = [];
  if (before.currentRoute !== after.currentRoute) keys.push("navigation");
  if (JSON.stringify(before.productFilters) !== JSON.stringify(after.productFilters)) {
    keys.push("productFilters");
  }
  if (JSON.stringify(before.selectedProductIds) !== JSON.stringify(after.selectedProductIds)) {
    keys.push("selectedProductIds");
  }
  if (JSON.stringify(before.paymentFilters) !== JSON.stringify(after.paymentFilters)) {
    keys.push("paymentFilters");
  }
  if (before.inspectedPaymentCode !== after.inspectedPaymentCode) {
    keys.push("inspectedPaymentCode");
  }
  if (JSON.stringify(before.reportDraft) !== JSON.stringify(after.reportDraft)) {
    keys.push("reportDraft");
  }
  if (before.activeReportId !== after.activeReportId) {
    keys.push("activeReportId");
  }
  return keys;
}

export const appStore = createStore<AppState>((set, get) => ({
  role: "analyst",
  setRole: (role) => set({ role }),

  currentRoute: "/",
  pendingNavigation: null,
  setCurrentRoute: (route) => set({ currentRoute: route }),
  requestNavigation: (route) => set({ currentRoute: route, pendingNavigation: route }),
  clearPendingNavigation: () => set({ pendingNavigation: null }),

  productFilters: { ...defaultProductFilters },
  setProductFilters: (patch) =>
    set((state) => ({
      productFilters: { ...state.productFilters, ...patch },
    })),
  resetProductFilters: () => set({ productFilters: { ...defaultProductFilters } }),

  selectedProductIds: [],
  selectedProductSkus: [],
  toggleProductSelection: (id) =>
    set((state) => {
      const exists = state.selectedProductIds.includes(id);
      if (exists) {
        return { selectedProductIds: state.selectedProductIds.filter((x) => x !== id) };
      }
      if (state.selectedProductIds.length >= 5) {
        return state;
      }
      return { selectedProductIds: [...state.selectedProductIds, id] };
    }),
  setSelectedProductIds: (ids, skus) =>
    set({
      selectedProductIds: ids.slice(0, 5),
      ...(skus !== undefined ? { selectedProductSkus: skus.slice(0, 5) } : {}),
    }),
  clearSelectedProducts: () => set({ selectedProductIds: [], selectedProductSkus: [] }),

  paymentFilters: { ...defaultPaymentFilters },
  setPaymentFilters: (patch) =>
    set((state) => ({
      paymentFilters: { ...state.paymentFilters, ...patch },
    })),
  resetPaymentFilters: () => set({ paymentFilters: { ...defaultPaymentFilters } }),

  inspectedPaymentCode: null,
  setInspectedPaymentCode: (code) => set({ inspectedPaymentCode: code }),

  reportDraft: { ...defaultReportDraft },
  setReportDraft: (patch) =>
    set((state) => ({
      reportDraft: { ...state.reportDraft, ...patch },
    })),
  activeReportId: null,
  setActiveReportId: (id) => set({ activeReportId: id }),

  faultInjection: { ...defaultFaultInjection },
  setFaultInjection: (patch) =>
    set((state) => ({
      faultInjection: { ...state.faultInjection, ...patch },
    })),
  resetFaultInjection: () => set({ faultInjection: { ...defaultFaultInjection } }),

  commandBarOpen: false,
  setCommandBarOpen: (open) => set({ commandBarOpen: open }),
  workflowDrawerOpen: false,
  setWorkflowDrawerOpen: (open) => set({ workflowDrawerOpen: open }),
  confirmMode: false,
  setConfirmMode: (confirm) => set({ confirmMode: confirm }),
  intentQuery: "",
  setIntentQuery: (query) => set({ intentQuery: query }),
  lastWorkflowUndoSnapshot: null,
  setLastWorkflowUndoSnapshot: (snapshot) => set({ lastWorkflowUndoSnapshot: snapshot }),
  agentChangedKeys: [],
  setAgentChangedKeys: (keys) => set({ agentChangedKeys: keys }),
  clearAgentChangedKeys: () => set({ agentChangedKeys: [] }),
  lastWorkflowCompletedAt: 0,
  bumpWorkflowCompletedAt: () => set({ lastWorkflowCompletedAt: Date.now() }),

  applyAgentStateUpdate: (before, after) => {
    const changed = computeChangedKeys(before, after);
    set({
      currentRoute: after.currentRoute,
      pendingNavigation: after.currentRoute !== before.currentRoute ? after.currentRoute : null,
      productFilters: { ...after.productFilters },
      selectedProductIds: [...after.selectedProductIds],
      selectedProductSkus: [...(after.selectedProductSkus ?? [])],
      paymentFilters: { ...after.paymentFilters },
      inspectedPaymentCode: after.inspectedPaymentCode,
      activeReportId: after.activeReportId,
      reportDraft: { ...after.reportDraft },
      lastWorkflowUndoSnapshot: before,
      agentChangedKeys: changed,
      lastWorkflowCompletedAt: Date.now(),
    });
  },

  getSnapshot: () => {
    const s = get();
    return {
      role: s.role,
      currentRoute: s.currentRoute,
      productFilters: { ...s.productFilters },
      selectedProductIds: [...s.selectedProductIds],
      selectedProductSkus: [...(s.selectedProductSkus ?? [])],
      paymentFilters: { ...s.paymentFilters },
      inspectedPaymentCode: s.inspectedPaymentCode,
      activeReportId: s.activeReportId,
      reportDraft: { ...s.reportDraft },
    };
  },

  restoreSnapshot: (snapshot) =>
    set({
      role: snapshot.role,
      currentRoute: snapshot.currentRoute,
      pendingNavigation: snapshot.currentRoute,
      productFilters: { ...snapshot.productFilters },
      selectedProductIds: [...snapshot.selectedProductIds],
      selectedProductSkus: [...(snapshot.selectedProductSkus ?? [])],
      paymentFilters: { ...snapshot.paymentFilters },
      inspectedPaymentCode: snapshot.inspectedPaymentCode,
      activeReportId: snapshot.activeReportId,
      reportDraft: { ...snapshot.reportDraft },
      lastWorkflowCompletedAt: Date.now(),
    }),

  resetAllUiState: () =>
    set({
      role: "analyst",
      currentRoute: "/",
      pendingNavigation: null,
      productFilters: { ...defaultProductFilters },
      selectedProductIds: [],
      selectedProductSkus: [],
      paymentFilters: { ...defaultPaymentFilters },
      inspectedPaymentCode: null,
      activeReportId: null,
      reportDraft: { ...defaultReportDraft },
      faultInjection: { ...defaultFaultInjection },
      commandBarOpen: false,
      workflowDrawerOpen: false,
      confirmMode: false,
      intentQuery: "",
      lastWorkflowUndoSnapshot: null,
      agentChangedKeys: [],
      lastWorkflowCompletedAt: 0,
    }),

  getCurrentUser: () => DEMO_USERS[get().role],
}));
