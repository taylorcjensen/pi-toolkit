import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ResolvedConfig } from "../config";
import { setupPermissionGateHook } from "./permission-gate";
import { setupPoliciesHook } from "./policies";
import { setupUrlDenylistHook } from "./url-denylist";

export function setupGuardrailsHooks(pi: ExtensionAPI, config: ResolvedConfig) {
  const removers: Array<() => void> = [];
  const remove = () => { for (const off of removers.splice(0)) off(); };
  try {
    for (const setup of [setupPoliciesHook, setupUrlDenylistHook, setupPermissionGateHook]) {
      const off = setup(pi, config);
      if (off) removers.push(off);
    }
  } catch (error) {
    remove();
    throw error;
  }
  return remove;
}
