#!/usr/bin/env bash
# All runtime modules compile together under strict mode. This inventory is
# checked by validate.sh, so a new module cannot bypass the source guards.
CMO_STRICT_MODULES=(
  activationController
  constants
  lifecycle
  theme
  extension
  overviewBridge
  panelBridge
  panelLauncher
  overviewBackdrop
  workspaceSwipe
  overviewScene
  overviewKeyboard
  overview
  workspacesView
  windowContextMenu
  windowClone
  windowOverlay
  workspace
  appIcons
  appUsage
  appSearch
  appActions
  appCatalog
  appContextMenu
  appGrid
  searchFiles
  searchActions
  searchPlaces
  searchCalculator
  searchResults
)

cmo_is_strict_module() {
  local candidate="$1"
  local module
  for module in "${CMO_STRICT_MODULES[@]}"; do
    if [[ "$module" == "$candidate" ]]; then
      return 0
    fi
  done
  return 1
}
