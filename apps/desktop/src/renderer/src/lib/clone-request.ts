/** Opens the clone dialog from outside the sidebar, which owns it. An address given with it is filled in. */
export const CLONE_REPOSITORY_EVENT = "capsule:clone-repository";

export function requestClone(address = ""): void {
  window.dispatchEvent(new CustomEvent<string>(CLONE_REPOSITORY_EVENT, { detail: address }));
}
