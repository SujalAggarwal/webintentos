import { appStore, UiStateSnapshot } from "@/lib/store/store-core";
import { Role } from "@/lib/types";

export function hydrateServerStore(role: Role, appState?: Partial<UiStateSnapshot>) {
  const store = appStore.getState();
  store.resetAllUiState();
  store.setRole(role);
  if (!appState) return;

  if (appState.currentRoute) store.setCurrentRoute(appState.currentRoute);
  if (appState.selectedProductIds) store.setSelectedProductIds(appState.selectedProductIds);
  if (appState.productFilters) store.setProductFilters(appState.productFilters);
  if (appState.paymentFilters) store.setPaymentFilters(appState.paymentFilters);
  if (appState.inspectedPaymentCode !== undefined) {
    store.setInspectedPaymentCode(appState.inspectedPaymentCode);
  }
  if (appState.activeReportId !== undefined) {
    store.setActiveReportId(appState.activeReportId);
  }
  if (appState.reportDraft) store.setReportDraft(appState.reportDraft);
}
