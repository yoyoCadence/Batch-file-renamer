import {
  EMPTY_SCOPE,
  applyRulesToName,
  buildPreviewRows,
  codedError,
  diffSpan,
  errorDetail,
  escapeReservedName,
  executionLogToCsv,
  filterSources,
  getFileName,
  isScopeActive,
  joinDisplayPath,
  nextAvailableName,
  normalizeRule,
  normalizeRules,
  traceRulesToName,
  parsePreviewCsv,
  parseValueLines,
  rowsToCsv,
  sanitizeFilename,
  stripTrailingDotOrSpace,
  summarizeExtensions,
  validateRows
} from "./rules.js";
import {
  DEFAULT_SETTINGS,
  LANGUAGES,
  PET_DIALOGUES,
  PET_MOTION_MODES,
  PETS,
  TEMPLATES,
  THEMES,
  applyAppearance,
  applyTranslations,
  loadRulePresets,
  loadSession,
  loadSettings,
  normalizeSettings,
  saveRulePresets,
  saveSession,
  saveSettings,
  t
} from "./settings.js";
import { storageAvailable } from "./storage.js";
import { isReady, normalizeRowStatus, statusCode, statusLabel } from "./status.js";
import { CSV_MAX_BYTES, parseCsvRecords } from "./csv.js";
import { fileExists, withWriteLock } from "./filesystem.js";
import { createBatch, createExecutionPlan, reconcileRecoveryDependencies, recoverableEntries, recoveryReport, runBatch, undoBatch } from "./execution.js";
import { attachBindings, bindImportedRows, mergeOverrides, rowBucket, rowCounts } from "./preview-state.js";

const state = {
  previewTime: new Date(),
  pendingCsv: null,
  csvMappingDirty: false,
  mode: "rename",
  sources: [],
  template: null,
  outputDirectory: null,
  rules: [],
  presets: [],
  // Which of the loaded sources this batch touches. Reset whenever sources are (re)loaded so
  // a filter from a previous folder cannot silently narrow the next one.
  scope: { ...EMPTY_SCOPE },
  rows: [],
  overrides: new Map(),
  rowsRevision: 0,
  importedPlan: false,
  busy: false,
  batches: [],
  activeBatch: null,
  selectedRows: new Set(),
  showFullPath: false,
  // Which status bucket the table is narrowed to, or null for everything. Filtering and
  // searching are view concerns only -- execution always reads the full row set.
  statusFilter: null,
  rowSearch: "",
  // Rows the user explicitly took out of the batch. Unlike the view filters, this DOES change
  // what executes. Keyed by row id, which is stable across re-previews.
  excludedRows: new Set(),
  sourceDirectoryHandle: null,
  lastBatch: null,
  lastExecutionReport: [],
  ruleDragIndex: null,
  livePreviewTimer: null,
  installPrompt: null,
  updateWorker: null,
  updateDismissed: false,
  reloadRequested: false,
  settings: loadSettings(),
  pet: {
    x: 32,
    y: 120,
    vx: 0.035,
    vy: 0.026,
    dragging: false,
    dragOffsetX: 0,
    dragOffsetY: 0,
    frame: null,
    bubbleTimer: null,
    nextDialogueAt: 0,
    lastDialogue: "",
    lastTime: 0,
    justDragged: false,
    action: "idle",
    actionUntil: 0,
    nextActionAt: 0,
    lastRandomAction: "idle",
    facing: 1,
    motionPhase: "walk",
    motionUntil: 0,
    motionStartedAt: 0,
    motionDuration: 0,
    motionKind: "walk",
    motionSwitched: false,
    targetX: 0,
    targetY: 0,
    startX: 0,
    startY: 0,
    endX: 0,
    endY: 0,
    surfaceY: 0
  }
};

const hasFileSystemAccess = "showDirectoryPicker" in window && "showOpenFilePicker" in window;
const PET_RANDOM_ACTIONS = ["hop", "cheer", "stretch", "spin", "idle"];
const PET_ACTION_DURATIONS = {
  idle: 900,
  hop: 920,
  cheer: 1100,
  stretch: 1250,
  spin: 860,
  walk: 1200,
  portal: 1450,
  copter: 1700,
  rope: 1600,
  "panic-held": 520
};
const SYSTEM_FILE_NAMES = new Set(["desktop.ini", "thumbs.db", "ehthumbs.db", ".ds_store", ".localized"]);
// Declared here rather than next to their use because `init()` runs at module scope below,
// and a `const` referenced during that first render would still be in its temporal dead zone.
const SAMPLE_FALLBACK = "50-INDS-AT-52602_0.pdf";
const LIVE_PREVIEW_DELAY = 200;
// Plain-language explanation per blocked status. Statuses covered by the capability strip
// (Preview only / Source folder only / Output permission needed) are explained there instead
// of repeating the same sentence on every row.
const STATUS_REASONS = {
  duplicate: "reason.duplicateTarget",
  occupied: "reason.targetExists",
  invalid: "reason.invalidFilename",
  reserved: "reason.reservedName",
  trailing: "reason.trailingDotOrSpace",
  unchanged: "reason.noChange",
  excluded: "reason.excluded",
  emptyName: "reason.targetNameEmpty",
  emptyFolder: "reason.targetFolderEmpty"
};
// Only statuses with a deterministic repair get a button; anything needing a human decision
// (a rule error, a permission problem) does not.
const ROW_FIXES = {
  duplicate: { labelKey: "fix.autoNumber", kind: "autoNumber" },
  occupied: { labelKey: "fix.autoNumber", kind: "autoNumber" },
  invalid: { labelKey: "fix.sanitize", kind: "sanitize" },
  reserved: { labelKey: "fix.escapeReserved", kind: "escapeReserved" },
  trailing: { labelKey: "fix.stripTrailing", kind: "stripTrailing" }
};
const $ = (id) => document.getElementById(id);

const els = {
  supportBadge: $("supportBadge"),
  supportDetail: $("supportDetail"),
  installButton: $("installButton"),
  openSettingsButton: $("openSettingsButton"),
  settingsPanel: $("settingsPanel"),
  closeSettingsButton: $("closeSettingsButton"),
  resetSettingsButton: $("resetSettingsButton"),
  languageSelect: $("languageSelect"),
  templateSelect: $("templateSelect"),
  themeSelect: $("themeSelect"),
  petEnabledInput: $("petEnabledInput"),
  petTypeSelect: $("petTypeSelect"),
  petMotionSelect: $("petMotionSelect"),
  templateCards: $("templateCards"),
  currentLookText: $("currentLookText"),
  petLayer: $("petLayer"),
  petCompanion: $("petCompanion"),
  petBubble: $("petBubble"),
  fileSummary: $("fileSummary"),
  renameSetup: $("renameSetup"),
  copySetup: $("copySetup"),
  pickSourceFolderButton: $("pickSourceFolderButton"),
  addFilesButton: $("addFilesButton"),
  clearSourcesButton: $("clearSourcesButton"),
  fileInput: $("fileInput"),
  sourceList: $("sourceList"),
  templateName: $("templateName"),
  outputFolderName: $("outputFolderName"),
  copyCount: $("copyCount"),
  pickTemplateButton: $("pickTemplateButton"),
  pickOutputFolderButton: $("pickOutputFolderButton"),
  clearCopySetupButton: $("clearCopySetupButton"),
  templateInput: $("templateInput"),
  targetSelect: $("targetSelect"),
  directionSelect: $("directionSelect"),
  delimiterInput: $("delimiterInput"),
  segmentInput: $("segmentInput"),
  charStartInput: $("charStartInput"),
  charLengthInput: $("charLengthInput"),
  valueModeSelect: $("valueModeSelect"),
  staticInput: $("staticInput"),
  seqStartInput: $("seqStartInput"),
  seqStepInput: $("seqStepInput"),
  padInput: $("padInput"),
  valueListInput: $("valueListInput"),
  directionField: $("directionField"),
  delimiterField: $("delimiterField"),
  segmentField: $("segmentField"),
  charStartField: $("charStartField"),
  charLengthField: $("charLengthField"),
  staticField: $("staticField"),
  seqStartField: $("seqStartField"),
  seqStepField: $("seqStepField"),
  padField: $("padField"),
  listField: $("listField"),
  valueModeField: $("valueModeField"),
  findField: $("findField"),
  replaceField: $("replaceField"),
  regexField: $("regexField"),
  caseField: $("caseField"),
  findInput: $("findInput"),
  replaceInput: $("replaceInput"),
  useRegexInput: $("useRegexInput"),
  caseInsensitiveInput: $("caseInsensitiveInput"),
  caseModeField: $("caseModeField"),
  caseModeSelect: $("caseModeSelect"),
  affixPositionField: $("affixPositionField"),
  affixPositionSelect: $("affixPositionSelect"),
  affixTextField: $("affixTextField"),
  affixTextInput: $("affixTextInput"),
  extensionField: $("extensionField"),
  newExtensionInput: $("newExtensionInput"),
  cleanupField: $("cleanupField"),
  cleanupModeSelect: $("cleanupModeSelect"),
  sampleOutput: $("sampleOutput"),
  addRuleButton: $("addRuleButton"),
  clearRulesButton: $("clearRulesButton"),
  presetSelect: $("presetSelect"),
  savePresetButton: $("savePresetButton"),
  deletePresetButton: $("deletePresetButton"),
  previewButton: $("previewButton"),
  ruleList: $("ruleList"),
  previewSummary: $("previewSummary"),
  executionSummary: $("executionSummary"),
  resetTargetNamesButton: $("resetTargetNamesButton"),
  resetOverridesButton: $("resetOverridesButton"),
  newPreviewButton: $("newPreviewButton"),
  bindCsvButton: $("bindCsvButton"),
  controlledWritesInput: $("controlledWritesInput"),
  cancelBatchButton: $("cancelBatchButton"),
  exportRecoveryButton: $("exportRecoveryButton"),
  exportCsvButton: $("exportCsvButton"),
  exportSpreadsheetButton: $("exportSpreadsheetButton"),
  persistenceWarning: $("persistenceWarning"),
  csvBindingPanel: $("csvBindingPanel"),
  csvMappingFields: $("csvMappingFields"),
  csvBindingSummary: $("csvBindingSummary"),
  csvErrorReport: $("csvErrorReport"),
  applyCsvMappingButton: $("applyCsvMappingButton"),
  importCsvButton: $("importCsvButton"),
  executeButton: $("executeButton"),
  undoButton: $("undoButton"),
  exportLogButton: $("exportLogButton"),
  csvInput: $("csvInput"),
  targetFolderInput: $("targetFolderInput"),
  pickPreviewOutputFolderButton: $("pickPreviewOutputFolderButton"),
  applyFolderSelectedButton: $("applyFolderSelectedButton"),
  applyFolderAllButton: $("applyFolderAllButton"),
  showFullPathInput: $("showFullPathInput"),
  rowSearchInput: $("rowSearchInput"),
  excludeSelectedButton: $("excludeSelectedButton"),
  includeSelectedButton: $("includeSelectedButton"),
  statusLegend: $("statusLegend"),
  legendCountOk: $("legendCountOk"),
  legendCountWarn: $("legendCountWarn"),
  legendCountError: $("legendCountError"),
  sourceCapability: $("sourceCapability"),
  capabilityTitle: $("capabilityTitle"),
  capabilityDetail: $("capabilityDetail"),
  scopeStrip: $("scopeStrip"),
  scopeSummary: $("scopeSummary"),
  extensionChips: $("extensionChips"),
  scopeIncludeInput: $("scopeIncludeInput"),
  scopeExcludeInput: $("scopeExcludeInput"),
  clearScopeButton: $("clearScopeButton"),
  previewBody: $("previewBody"),
  statusText: $("statusText"),
  petImage: $("petImage"),
  updateBanner: $("updateBanner"),
  updateNowButton: $("updateNowButton"),
  dismissUpdateButton: $("dismissUpdateButton")
};

init();

function init() {
  populateSettingsControls();
  applyCurrentSettings();
  // Restore before the first render so the builder comes back the way it was left.
  state.presets = loadRulePresets();
  restoreSession();

  document.querySelectorAll("input[name='mode']").forEach((input) => {
    input.addEventListener("change", () => {
      state.mode = input.value;
      resetPreviewRows();
      updateMode();
      renderPreview(); // An imported plan is not rebuilt by the live preview, so show its reset rows now
      schedulePreview();
      setStatusKey("status.modeSelected", { mode: tKey(`mode.${state.mode}`) });
    });
  });

  els.pickSourceFolderButton.addEventListener("click", pickSourceFolder);
  els.addFilesButton.addEventListener("click", () => els.fileInput.click());
  els.clearSourcesButton.addEventListener("click", clearSources);
  els.fileInput.addEventListener("change", addPreviewFiles);
  els.renameSetup.addEventListener("dragover", handleSourceDragOver);
  els.renameSetup.addEventListener("dragleave", handleSourceDragLeave);
  els.renameSetup.addEventListener("drop", handleSourceDrop);
  [els.scopeIncludeInput, els.scopeExcludeInput].forEach((control) => {
    control.addEventListener("input", () => {
      state.scope.include = els.scopeIncludeInput.value;
      state.scope.exclude = els.scopeExcludeInput.value;
      onScopeChanged();
    });
  });
  els.clearScopeButton.addEventListener("click", () => {
    resetScope();
    onScopeChanged();
    setStatusKey("status.scopeCleared");
  });
  els.pickTemplateButton.addEventListener("click", pickTemplate);
  els.pickOutputFolderButton.addEventListener("click", pickOutputFolder);
  els.clearCopySetupButton.addEventListener("click", clearCopySetup);
  els.templateInput.addEventListener("change", addTemplateFromInput);
  els.copyCount.addEventListener("change", () => {
    resetPreviewRows();
    renderAll();
    schedulePreview();
  });
  // The value list feeds rule output, so it must refresh like any other rule field.
  els.valueListInput.addEventListener("input", () => {
    renderRules();
    schedulePreview();
  });

  [
    els.targetSelect,
    els.directionSelect,
    els.delimiterInput,
    els.segmentInput,
    els.charStartInput,
    els.charLengthInput,
    els.valueModeSelect,
    els.staticInput,
    els.seqStartInput,
    els.seqStepInput,
    els.padInput,
    els.findInput,
    els.replaceInput,
    els.useRegexInput,
    els.caseInsensitiveInput,
    els.caseModeSelect,
    els.affixPositionSelect,
    els.affixTextInput,
    els.newExtensionInput,
    els.cleanupModeSelect
  ].forEach((control) => control.addEventListener("input", updateRuleControls));

  els.presetSelect.addEventListener("change", loadPreset);
  els.savePresetButton.addEventListener("click", savePreset);
  els.deletePresetButton.addEventListener("click", deletePreset);
  els.addRuleButton.addEventListener("click", addRule);
  els.clearRulesButton.addEventListener("click", () => {
    state.rules = [];
    renderRules();
    schedulePreview();
    setStatusKey("status.rulesCleared");
  });
  els.previewButton.addEventListener("click", previewRules);
  els.resetTargetNamesButton.addEventListener("click", resetTargetNames);
  els.resetOverridesButton.addEventListener("click", () => {
    state.overrides.clear();
    state.rowsRevision++;
    if (state.importedPlan) {
      state.rows = validateForApp(state.rows.map((row) => ({
        ...row, targetName: row.generatedTargetName, manual: false,
        targetExists: false, filesystemError: null, needsCheck: true, status: "OK", statusDetail: null
      })));
      renderPreview();
    }
    else runLivePreview();
  });
  els.bindCsvButton.addEventListener("click", bindCsvPlan);
  els.newPreviewButton.addEventListener("click", () => {
    state.importedPlan = false; state.pendingCsv = null;
    state.overrides.clear(); state.excludedRows.clear();
    resetPreviewRows(); runLivePreview();
  });
  els.controlledWritesInput.addEventListener("change", renderCapability);
  els.cancelBatchButton.addEventListener("click", () => {
    if (state.activeBatch) state.activeBatch.cancelRequested = true;
    setStatusKey("review.cancelRequested");
  });
  els.exportRecoveryButton.addEventListener("click", () => {
    downloadBlob(new Blob([JSON.stringify(recoveryReport(state.batches), null, 2)], { type: "application/json" }), "rename-recovery.json");
  });
  els.exportCsvButton.addEventListener("click", () => exportCsv());
  els.exportSpreadsheetButton.addEventListener("click", () => exportCsv(true));
  els.applyCsvMappingButton.addEventListener("click", () => applyCsvImport(true));
  els.importCsvButton.addEventListener("click", () => els.csvInput.click());
  els.csvInput.addEventListener("change", importCsv);
  els.executeButton.addEventListener("click", executeRows);
  els.undoButton.addEventListener("click", undoLastBatch);
  els.exportLogButton.addEventListener("click", exportExecutionLog);
  els.pickPreviewOutputFolderButton.addEventListener("click", pickOutputFolder);
  els.applyFolderSelectedButton.addEventListener("click", () => applyFolderLabel("selected"));
  els.applyFolderAllButton.addEventListener("click", () => applyFolderLabel("all"));
  els.rowSearchInput.addEventListener("input", () => {
    state.rowSearch = els.rowSearchInput.value;
    renderPreview();
  });
  els.excludeSelectedButton.addEventListener("click", () => toggleExclusion(true));
  els.includeSelectedButton.addEventListener("click", () => toggleExclusion(false));
  els.statusLegend.addEventListener("click", (event) => {
    const chip = event.target.closest(".legend-chip");
    if (chip) {
      toggleStatusFilter(chip.dataset.filter);
    }
  });
  els.showFullPathInput.addEventListener("change", () => {
    state.showFullPath = els.showFullPathInput.checked;
    renderPreview();
  });
  els.openSettingsButton.addEventListener("click", openSettings);
  els.closeSettingsButton.addEventListener("click", closeSettings);
  els.resetSettingsButton.addEventListener("click", resetSettings);
  els.settingsPanel.addEventListener("click", (event) => {
    if (event.target === els.settingsPanel) {
      closeSettings();
    }
  });
  [els.languageSelect, els.templateSelect, els.themeSelect, els.petTypeSelect, els.petMotionSelect].forEach((control) => {
    control.addEventListener("change", applySettingsFromForm);
  });
  els.petEnabledInput.addEventListener("change", () => {
    els.petTypeSelect.disabled = !els.petEnabledInput.checked;
    els.petMotionSelect.disabled = !els.petEnabledInput.checked;
    applySettingsFromForm();
  });
  els.petCompanion.addEventListener("pointerdown", startPetDrag);
  els.petCompanion.addEventListener("click", reactToPet);

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    state.installPrompt = event;
    els.installButton.hidden = false;
  });
  window.addEventListener("beforeunload", (event) => {
    if (state.busy || state.batches.some((batch) => recoverableEntries(batch).length)) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
  window.addEventListener("resize", () => {
    clampPetPosition();
    renderPetPosition();
  });
  els.installButton.addEventListener("click", async () => {
    if (!state.installPrompt) {
      return;
    }
    state.installPrompt.prompt();
    await state.installPrompt.userChoice;
    state.installPrompt = null;
    els.installButton.hidden = true;
  });
  els.updateNowButton.addEventListener("click", applyPendingUpdate);
  els.dismissUpdateButton.addEventListener("click", () => {
    state.updateDismissed = true;
    els.updateBanner.hidden = true;
  });

  if ("serviceWorker" in navigator) {
    registerServiceWorker();
  }

  updateSupportBadge();
  updateMode();
  updateRuleControls();
  renderPresets();
  renderAll();
}

function registerServiceWorker() {
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // First claim and updates applied in another tab must never erase a plan
    // or recovery handles. Reload only the idle tab that requested the update.
    if (state.reloadRequested && !hasWorkingFiles()) window.location.reload();
  });

  navigator.serviceWorker.register("./service-worker.js").then((registration) => {
    watchServiceWorkerRegistration(registration);
    window.setInterval(() => registration.update(), 60 * 60 * 1000);
    registration.update().catch(() => {
      // Update checks are opportunistic; the app can keep running from cache.
    });
  }).catch(() => {
    setStatusKey("status.swFailed");
  });
}

function watchServiceWorkerRegistration(registration) {
  if (registration.waiting && navigator.serviceWorker.controller) {
    showUpdateAvailable(registration.waiting);
  }

  registration.addEventListener("updatefound", () => {
    const worker = registration.installing;
    if (!worker) {
      return;
    }
    worker.addEventListener("statechange", () => {
      if (worker.state === "installed" && navigator.serviceWorker.controller) {
        showUpdateAvailable(worker);
      }
    });
  });
}

function showUpdateAvailable(worker) {
  state.updateWorker = worker;
  if (!state.updateDismissed) {
    els.updateBanner.hidden = false;
  }
  setStatusKey("status.updateReady");
}

function applyPendingUpdate() {
  if (hasWorkingFiles()) { setStatusKey("review.updateDeferred"); return; }
  state.reloadRequested = true;
  if (!state.updateWorker) {
    window.location.reload();
    return;
  }
  els.updateNowButton.disabled = true;
  setStatusKey("status.updateApplying");
  state.updateWorker.postMessage({ type: "SKIP_WAITING" });
}

function hasWorkingFiles() {
  return state.busy || state.sources.length > 0 || Boolean(state.template) || state.rows.length > 0
    || state.batches.some((batch) => recoverableEntries(batch).length > 0);
}

function populateSettingsControls() {
  fillSelect(els.languageSelect, LANGUAGES, (item) => item.label);
  fillSelect(els.templateSelect, TEMPLATES, (item) => tKey(item.labelKey));
  fillSelect(els.themeSelect, THEMES, (item) => tKey(item.labelKey));
  fillSelect(els.petMotionSelect, PET_MOTION_MODES, (item) => tKey(item.labelKey));
  fillGroupedSelect(els.petTypeSelect, PETS, (item) => tKey(item.labelKey));
  renderTemplateCards();
}

function fillSelect(select, items, labelFor) {
  select.innerHTML = "";
  for (const item of items) {
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = labelFor(item);
    select.append(option);
  }
}

function fillGroupedSelect(select, items, labelFor) {
  select.innerHTML = "";
  const groups = new Map();
  for (const item of items) {
    const groupKey = item.groupKey || "";
    if (!groups.has(groupKey)) {
      const group = groupKey ? document.createElement("optgroup") : select;
      if (groupKey) {
        group.label = tKey(groupKey);
        select.append(group);
      }
      groups.set(groupKey, group);
    }
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = labelFor(item);
    groups.get(groupKey).append(option);
  }
}

function applyCurrentSettings() {
  state.settings = normalizeSettings(state.settings);
  applyAppearance(state.settings);
  applyTranslations(document, state.settings.language);
  els.languageSelect.value = state.settings.language;
  els.templateSelect.value = state.settings.template;
  els.themeSelect.value = state.settings.theme;
  els.petEnabledInput.checked = state.settings.petEnabled;
  els.petTypeSelect.value = state.settings.petType;
  els.petMotionSelect.value = state.settings.petMotion;
  els.petTypeSelect.disabled = !state.settings.petEnabled;
  els.petMotionSelect.disabled = !state.settings.petEnabled;
  populateSettingsLabels();
  updatePet();
  updateSupportBadge();
  // The preset dropdown carries translated placeholder text, so it re-renders with language.
  renderPresets();
  renderAll();
  setStatusKey("status.ready");
}

function populateSettingsLabels() {
  fillSelect(els.templateSelect, TEMPLATES, (item) => tKey(item.labelKey));
  fillSelect(els.themeSelect, THEMES, (item) => tKey(item.labelKey));
  fillSelect(els.petMotionSelect, PET_MOTION_MODES, (item) => tKey(item.labelKey));
  fillGroupedSelect(els.petTypeSelect, PETS, (item) => tKey(item.labelKey));
  els.languageSelect.value = state.settings.language;
  els.templateSelect.value = state.settings.template;
  els.themeSelect.value = state.settings.theme;
  els.petEnabledInput.checked = state.settings.petEnabled;
  els.petTypeSelect.value = state.settings.petType;
  els.petMotionSelect.value = state.settings.petMotion;
  els.petTypeSelect.disabled = !state.settings.petEnabled;
  els.petMotionSelect.disabled = !state.settings.petEnabled;
  renderTemplateCards();
  const template = TEMPLATES.find((item) => item.id === state.settings.template);
  const theme = THEMES.find((item) => item.id === state.settings.theme);
  els.currentLookText.textContent = `${tKey(template?.labelKey || "template.material")} / ${tKey(theme?.labelKey || "theme.sage")}`;
}

function openSettings() {
  els.languageSelect.value = state.settings.language;
  els.templateSelect.value = state.settings.template;
  els.themeSelect.value = state.settings.theme;
  els.petEnabledInput.checked = state.settings.petEnabled;
  els.petTypeSelect.value = state.settings.petType;
  els.petMotionSelect.value = state.settings.petMotion;
  els.petTypeSelect.disabled = !state.settings.petEnabled;
  els.petMotionSelect.disabled = !state.settings.petEnabled;
  renderTemplateCards();
  els.settingsPanel.hidden = false;
}

function closeSettings() {
  els.settingsPanel.hidden = true;
}

function applySettingsFromForm() {
  state.settings = saveSettings({
    language: els.languageSelect.value,
    template: els.templateSelect.value,
    theme: els.themeSelect.value,
    petEnabled: els.petEnabledInput.checked,
    petType: els.petTypeSelect.value,
    petMotion: els.petMotionSelect.value
  });
  applyCurrentSettings();
  setStatusKey(storageAvailable() ? "status.settingsApplied" : "phase2.storageFailed");
}

function resetSettings() {
  state.settings = saveSettings(DEFAULT_SETTINGS);
  applyCurrentSettings();
  setStatusKey(storageAvailable() ? "status.settingsReset" : "phase2.storageFailed");
}

function renderTemplateCards() {
  const selectedTemplate = els.templateSelect.value || state.settings.template;
  els.templateCards.innerHTML = "";
  for (const template of TEMPLATES) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "template-card";
    card.dataset.active = String(template.id === selectedTemplate);
    card.style.backgroundImage = `linear-gradient(180deg, rgb(0 0 0 / 0.06), rgb(0 0 0 / 0.38)), url("${template.background}")`;
    card.innerHTML = `<strong>${escapeHtml(tKey(template.labelKey))}</strong><span>${escapeHtml(tKey(template.descriptionKey))}</span>`;
    card.addEventListener("click", () => {
      els.templateSelect.value = template.id;
      applySettingsFromForm();
    });
    els.templateCards.append(card);
  }
}

function updateSupportBadge() {
  if (hasFileSystemAccess) {
    els.supportBadge.textContent = tKey("support.direct");
    els.supportDetail.textContent = tKey("guide.supportDirect");
    els.supportBadge.dataset.state = "ok";
  } else {
    els.supportBadge.textContent = tKey("support.limited");
    els.supportDetail.textContent = tKey("guide.supportLimited");
    els.supportBadge.dataset.state = "limited";
  }
}

function updateMode() {
  els.renameSetup.hidden = state.mode !== "rename";
  els.copySetup.hidden = state.mode !== "copy";
  renderFileSummary();
  renderCapability();
}

function resetPreviewRows() {
  state.rowsRevision++;
  if (state.importedPlan) state.rows = state.rows.map((row) => normalizeRowStatus({ ...row, bound: false, sourceRef: null, targetDirectory: null, status: "Binding required", terminal: false }));
  else state.rows = [];
  state.selectedRows.clear();
}

function isIgnorableSystemFile(name) {
  const lower = String(name).trim().toLowerCase();
  return SYSTEM_FILE_NAMES.has(lower) || lower.startsWith("~$") || lower.endsWith(".tmp") || lower.endsWith(".temp");
}

async function pickSourceFolder() {
  if (state.busy) return;
  if (!hasFileSystemAccess) {
    setStatusKey("status.folderNeedsChromium");
    els.fileInput.click();
    return;
  }

  try {
    const directoryHandle = await window.showDirectoryPicker({ mode: "readwrite" });
    if (state.busy) return;
    state.sourceDirectoryHandle = directoryHandle;
    const sources = [];
    let skipped = 0;
    for await (const [name, handle] of directoryHandle.entries()) {
      if (handle.kind !== "file") {
        continue;
      }
      if (isIgnorableSystemFile(name)) {
        skipped += 1;
        continue;
      }
      sources.push({
        id: crypto.randomUUID(),
        name,
        path: `${directoryHandle.name}/${name}`,
        folder: directoryHandle.name,
        folderKey: "source",
        key: `source:${name}`,
        ref: {
          kind: "directoryFile",
          directoryHandle,
          fileHandle: handle
        }
      });
    }
    state.sources = sources.sort((a, b) => a.name.localeCompare(b.name));
    resetScope();
    state.excludedRows.clear();
    if (!state.importedPlan) state.overrides.clear();
    resetPreviewRows();
    renderAll();
    schedulePreview();
    setStatusKey(skipped > 0 ? "status.loadedFromFolderWithSkipped" : "status.loadedFromFolder", {
      count: state.sources.length,
      name: directoryHandle.name,
      skipped
    });
  } catch (error) {
    if (error.name !== "AbortError") {
      setStatusKey("status.folderSelectionFailed", { message: error.message });
    }
  }
}

function addPreviewFiles() {
  addSourceFiles(els.fileInput.files);
  els.fileInput.value = "";
}

function addSourceFiles(fileList) {
  if (state.busy) return;
  const files = Array.from(fileList || []);
  if (files.length === 0) {
    return;
  }
  const visibleFiles = files.filter((file) => !isIgnorableSystemFile(file.name));
  const skipped = files.length - visibleFiles.length;
  state.sourceDirectoryHandle = null;
  state.sources = visibleFiles.map((file, index) => ({
    id: crypto.randomUUID(),
    name: file.name,
    path: file.webkitRelativePath || file.name,
    folder: tKey("folder.browserFiles"),
    folderKey: "preview",
    key: `file:${index}:${file.name}`,
    ref: {
      kind: "pickedFile",
      file
    }
  }));
  resetScope();
  state.excludedRows.clear();
  if (!state.importedPlan) state.overrides.clear();
  resetPreviewRows();
  renderAll();
  schedulePreview();
  setStatusKey(skipped > 0 ? "status.loadedPreviewFilesWithSkipped" : "status.loadedPreviewFiles", {
    count: state.sources.length,
    skipped
  });
}

function handleSourceDragOver(event) {
  event.preventDefault();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = "copy";
  }
  els.renameSetup.classList.add("is-dragover");
}

function handleSourceDragLeave(event) {
  // Ignore moves between child elements; only clear when leaving the panel.
  if (event.currentTarget.contains(event.relatedTarget)) {
    return;
  }
  els.renameSetup.classList.remove("is-dragover");
}

function handleSourceDrop(event) {
  event.preventDefault();
  els.renameSetup.classList.remove("is-dragover");
  const files = event.dataTransfer?.files;
  if (files && files.length > 0) {
    addSourceFiles(files);
  }
}

function clearSources() {
  state.sources = [];
  state.sourceDirectoryHandle = null;
  resetScope();
  state.excludedRows.clear();
  if (!state.importedPlan) state.overrides.clear();
  resetPreviewRows();
  renderAll();
  schedulePreview();
  setStatusKey("status.sourceFilesCleared");
}

async function pickTemplate() {
  if (state.busy) return;
  if (!hasFileSystemAccess) {
    els.templateInput.click();
    return;
  }

  try {
    const [handle] = await window.showOpenFilePicker({ multiple: false });
    const file = await handle.getFile();
    if (state.busy) return;
    state.template = {
      name: file.name,
      path: file.name,
      key: `template:${crypto.randomUUID()}`,
      ref: {
        kind: "fileHandle",
        fileHandle: handle
      }
    };
    resetPreviewRows();
    renderAll();
    schedulePreview();
    setStatusKey("status.templateSelected", { name: file.name });
  } catch (error) {
    if (error.name !== "AbortError") {
      setStatusKey("status.templateSelectionFailed", { message: error.message });
    }
  }
}

function addTemplateFromInput() {
  const [file] = Array.from(els.templateInput.files || []);
  if (!file) {
    return;
  }
  state.template = {
    name: file.name,
    path: file.name,
    key: `template:${crypto.randomUUID()}`,
    ref: {
      kind: "pickedFile",
      file
    }
  };
  els.templateInput.value = "";
  resetPreviewRows();
  renderAll();
  schedulePreview();
  setStatusKey("status.templatePreviewSelected", { name: file.name });
}

async function pickOutputFolder() {
  if (state.busy) return;
  if (!hasFileSystemAccess) {
    setStatusKey("status.outputNeedsChromium");
    return;
  }

  try {
    const directoryHandle = await window.showDirectoryPicker({ mode: "readwrite" });
    if (state.busy) return;
    state.outputDirectory = {
      name: directoryHandle.name,
      handle: directoryHandle
    };
    els.targetFolderInput.value = directoryHandle.name;
    resetPreviewRows();
    renderAll();
    schedulePreview();
    setStatusKey("status.outputSelected", { name: directoryHandle.name });
  } catch (error) {
    if (error.name !== "AbortError") {
      setStatusKey("status.outputSelectionFailed", { message: error.message });
    }
  }
}

function clearCopySetup() {
  state.template = null;
  state.outputDirectory = null;
  state.excludedRows.clear();
  els.templateInput.value = "";
  els.copyCount.value = "5";
  els.targetFolderInput.value = "";
  resetPreviewRows();
  renderAll();
  schedulePreview();
  setStatusKey("status.copySetupCleared");
}

function updateRuleControls() {
  const target = els.targetSelect.value;
  const isSegment = target === "Segment";
  const isCharacter = target === "Character";
  const isReplace = target === "Replace";
  const isCase = target === "Case";
  const isAffix = target === "Affix";
  const isExtension = target === "Extension";
  const isCleanup = target === "Cleanup";
  const usesValueMode = isSegment || isCharacter;
  const mode = els.valueModeSelect.value;
  const isSequence = mode === "SeqUp" || mode === "SeqDown";

  els.directionField.hidden = !isSegment;
  els.delimiterField.hidden = !isSegment;
  els.segmentField.hidden = !isSegment;
  els.charStartField.hidden = !isCharacter;
  els.charLengthField.hidden = !isCharacter;
  els.valueModeField.hidden = !usesValueMode;
  els.staticField.hidden = !usesValueMode || mode !== "Static";
  els.listField.hidden = !usesValueMode || mode !== "List";
  els.seqStartField.hidden = !usesValueMode || !isSequence;
  els.seqStepField.hidden = !usesValueMode || !isSequence;
  els.padField.hidden = !usesValueMode || !isSequence;
  els.findField.hidden = !isReplace;
  els.replaceField.hidden = !isReplace;
  els.regexField.hidden = !isReplace;
  els.caseField.hidden = !isReplace;
  els.caseModeField.hidden = !isCase;
  els.affixPositionField.hidden = !isAffix;
  els.affixTextField.hidden = !isAffix;
  els.extensionField.hidden = !isExtension;
  els.cleanupField.hidden = !isCleanup;
  renderSample();
}

function addRule() {
  const rule = readRuleForm();
  state.rules.push(rule);
  renderRules();
  renderSample();
  schedulePreview();
  setStatusKey("status.ruleAdded", { count: state.rules.length });
}

function readRuleForm() {
  return normalizeRule({
    target: els.targetSelect.value,
    fromEnd: els.directionSelect.value === "FromEnd",
    delimiter: els.delimiterInput.value,
    segmentNo: Number.parseInt(els.segmentInput.value, 10),
    charStart: Number.parseInt(els.charStartInput.value, 10),
    charLength: Number.parseInt(els.charLengthInput.value, 10),
    valueMode: els.valueModeSelect.value,
    staticValue: els.staticInput.value,
    seqStart: Number.parseInt(els.seqStartInput.value, 10),
    seqStep: Number.parseInt(els.seqStepInput.value, 10),
    pad: Number.parseInt(els.padInput.value, 10),
    find: els.findInput.value,
    replaceWith: els.replaceInput.value,
    useRegex: els.useRegexInput.checked,
    caseInsensitive: els.caseInsensitiveInput.checked,
    caseMode: els.caseModeSelect.value,
    affixPosition: els.affixPositionSelect.value,
    affixText: els.affixTextInput.value,
    newExtension: els.newExtensionInput.value,
    cleanupMode: els.cleanupModeSelect.value,
    enabled: true
  });
}

// Rule edits should show their effect without the user having to ask. This runs the same
// engine as the button, but skips the filesystem collision checks: those need real IO and
// would fire on every keystroke. The button remains the way to fold in on-disk conflicts.
// The same debounce also persists the rule stack, so storage writes cannot pile up per
// keystroke either.
function schedulePreview() {
  window.clearTimeout(state.livePreviewTimer);
  state.livePreviewTimer = window.setTimeout(() => {
    persistSession();
    runLivePreview();
  }, LIVE_PREVIEW_DELAY);
}

function persistSession() {
  saveSession({
    rules: state.rules,
    valueListText: els.valueListInput.value,
    mode: state.mode
  });
}

// --- Rule presets ------------------------------------------------------------------------

function restoreSession() {
  const session = loadSession();
  state.rules = normalizeRules(session.rules);
  els.valueListInput.value = session.valueListText;
  state.mode = session.mode;
  const modeInput = document.querySelector(`input[name='mode'][value='${state.mode}']`);
  if (modeInput) {
    modeInput.checked = true;
  }
}

function renderPresets() {
  const selected = els.presetSelect.value;
  els.presetSelect.innerHTML = "";

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = state.presets.length > 0
    ? tKey("preset.choose")
    : tKey("preset.none");
  els.presetSelect.append(placeholder);

  for (const preset of state.presets) {
    const option = document.createElement("option");
    option.value = preset.id;
    option.textContent = `${preset.name} (${preset.rules.length})`;
    els.presetSelect.append(option);
  }

  els.presetSelect.value = state.presets.some((preset) => preset.id === selected) ? selected : "";
  els.presetSelect.disabled = state.presets.length === 0;
  els.deletePresetButton.disabled = !els.presetSelect.value;
}

function savePreset() {
  if (state.rules.length === 0) {
    setStatusKey("status.presetNoRules");
    return;
  }
  const name = String(window.prompt(tKey("preset.promptName")) || "").trim();
  if (!name) {
    return;
  }

  // Saving under an existing name overwrites it, which is what "save" means to most people;
  // silently creating a second entry with the same label would be worse.
  const existing = state.presets.find((preset) => preset.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    existing.rules = state.rules.map((rule) => ({ ...rule }));
  } else {
    state.presets.push({
      id: `preset-${Date.now()}-${state.presets.length}`,
      name: name.slice(0, 60),
      rules: state.rules.map((rule) => ({ ...rule }))
    });
  }

  state.presets = saveRulePresets(state.presets);
  renderPresets();
  els.presetSelect.value = state.presets.find((preset) => preset.name === name)?.id || "";
  els.deletePresetButton.disabled = !els.presetSelect.value;
  setStatusKey(existing ? "status.presetUpdated" : "status.presetSaved", { name });
}

function loadPreset() {
  const preset = state.presets.find((candidate) => candidate.id === els.presetSelect.value);
  els.deletePresetButton.disabled = !els.presetSelect.value;
  if (!preset) {
    return;
  }
  // Normalized on the way in as well as on the way out: a preset saved by an older version
  // can still carry fields this build no longer understands.
  state.rules = normalizeRules(preset.rules);
  resetPreviewRows();
  renderAll();
  schedulePreview();
  setStatusKey("status.presetLoaded", { name: preset.name, count: state.rules.length });
}

function deletePreset() {
  const preset = state.presets.find((candidate) => candidate.id === els.presetSelect.value);
  if (!preset) {
    return;
  }
  if (!window.confirm(tKey("preset.confirmDelete", { name: preset.name }))) {
    return;
  }
  state.presets = saveRulePresets(state.presets.filter((candidate) => candidate.id !== preset.id));
  renderPresets();
  setStatusKey("status.presetDeleted", { name: preset.name });
}

function runLivePreview() {
  if (state.busy || state.importedPlan) return;
  const activeRules = state.rules.filter((rule) => rule.enabled !== false);
  if (activeRules.length === 0 || state.mode === "rename" && state.sources.length > 0 && scopedSources().length === 0) {
    resetPreviewRows(); renderPreview(); return;
  }
  state.previewTime = new Date();
  const result = buildPreviewRows(previewOptions(activeRules));
  state.rowsRevision++;
  if (!result.ok) { state.rows = []; renderPreview(); setStatus(guardMessage(result)); return; }
  state.rows = validateForApp(mergeOverrides(result.rows, state.overrides));
  renderRules();
  renderPreview();
}

function previewOptions(activeRules = state.rules.filter((rule) => rule.enabled !== false)) {
  return {
    mode: state.mode,
    sources: scopedSources(),
    template: state.template,
    outputFolder: state.outputDirectory?.name || "",
    count: Number.parseInt(els.copyCount.value, 10),
    rules: activeRules,
    valueListText: els.valueListInput.value,
    previousRows: state.rows,
    now: state.previewTime,
    sourceFolderFallback: tKey("folder.sourceFolder")
  };
}

// Engine guards keep an English `message` for stability; render the localized text when the
// guard identified itself with a code.
function guardMessage(result) {
  return result.messageCode
    ? tKey(`guard.${result.messageCode}`, result.messageParams || {})
    : result.message;
}

async function previewRules() {
  if (state.busy) return;
  window.clearTimeout(state.livePreviewTimer);
  persistSession();
  if (!state.importedPlan && state.mode === "rename" && state.sources.length && !scopedSources().length) {
    resetPreviewRows(); renderPreview(); setStatusKey("status.scopeEmpty"); return;
  }
  if (!state.rows.length && !state.importedPlan) runLivePreview();
  if (!state.rows.length) return;
  const revision = state.rowsRevision;
  const checked = await revalidateWithFilesystem(state.rows);
  if (revision !== state.rowsRevision || state.busy) return;
  state.rows = checked;
  renderPreview();
  setStatusKey("status.previewGenerated", { count: state.rows.length });
}

async function revalidateWithFilesystem(rows) {
  const checkedRows = [];
  // Sequential IO bounds pressure on large directories.
  for (const row of attachBindings(rows, state)) {
    const next = { ...row, targetExists: false, filesystemError: null, needsCheck: false };
    const checkable = ["ready", "occupied", "filesystem", "pending", "duplicate"].includes(statusCode(row));
    if (!row.terminal && checkable && row.targetDirectory && (!row.imported || row.bound)) {
      try {
        if (row.action !== "Rename" || row.targetName !== row.sourceName) next.targetExists = await fileExists(row.targetDirectory, row.targetName);
      } catch (error) { next.filesystemError = { name: error.name, message: error.message }; }
    }
    checkedRows.push(next);
  }
  return validateForApp(checkedRows);
}

function resetTargetNames() {
  if (state.busy) return;
  for (const row of state.rows) state.overrides.set(row.id, { targetName: row.sourceName });
  state.rowsRevision++;
  state.rows = validateForApp(mergeOverrides(state.rows, state.overrides));
  renderPreview(); setStatusKey("status.targetNamesReset");
}

function applyFolderLabel() {
  // Display labels never grant access to another directory.
  setStatusKey("review.folderBindingOnly");
}

async function exportCsv(spreadsheet = false) {
  if (state.rows.length === 0) {
    setStatusKey("status.noPreviewExport");
    return;
  }
  const csv = rowsToCsv(state.rows, { spreadsheet });
  const csvName = spreadsheet ? "rename_spreadsheet_view.csv" : "rename_preview.csv";
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });

  if ("showSaveFilePicker" in window) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: csvName,
        types: [{ description: "CSV", accept: { "text/csv": [".csv"] } }]
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      setStatusKey("status.exportedCsv");
      return;
    } catch (error) {
      if (error.name === "AbortError") {
        return;
      }
    }
  }

  downloadBlob(blob, csvName);
  setStatusKey("status.downloadedCsv");
}

async function importCsv() {
  if (state.busy) return;
  const [file] = Array.from(els.csvInput.files || []);
  if (!file) return;
  try {
    if (file.size > CSV_MAX_BYTES) throw codedError("csvInvalid", tKey("phase2.csvTooLarge"));
    const text = await file.text();
    if (state.busy) return;
    const headers = (parseCsvRecords(text)[0] || []).map((header) => header.trim());
    const standard = ["Action", "SourceName", "TargetName"].every((field) => headers.includes(field));
    // Parse a standard file before touching the active plan: an unsupported version or a
    // spreadsheet view must leave the current rows, edits, exclusions and bindings as they were.
    const rows = standard ? parseCsvPlan(text, {}) : null;
    state.pendingCsv = text;
    state.csvMappingDirty = true;
    window.clearTimeout(state.livePreviewTimer);
    state.importedPlan = true; state.rowsRevision++;
    state.overrides.clear(); state.excludedRows.clear(); state.selectedRows.clear(); state.rows = [];
    renderCsvMapping(headers);
    if (rows) commitCsvRows(rows);
    else { renderPreview(); setStatusKey("phase2.mappingNeeded"); }
  } catch (error) { setStatusKey("status.importFailed", { message: error.message }); }
  finally { els.csvInput.value = ""; }
}

function parseCsvPlan(text, columnMap) {
  return parsePreviewCsv(text, { columnMap, collectErrors: true, importedFolderLabel: tKey("folder.imported") });
}

function commitCsvRows(rows) {
  state.csvMappingDirty = false;
  state.rowsRevision++; state.overrides.clear(); state.selectedRows.clear();
  state.rows = validateForApp(rows);
  renderPreview(); setStatusKey("review.csvUnbound", { count: rows.length });
}

function renderCsvMapping(headers) {
  els.csvMappingFields.replaceChildren();
  for (const field of ["Action", "SourceName", "SourcePath", "TargetName", "TargetFolder", "TargetPath"]) {
    const label = document.createElement("label");
    const title = document.createElement("span"); title.dataset.i18n = `phase2.column.${field}`; title.textContent = tKey(title.dataset.i18n);
    const select = document.createElement("select"); select.dataset.csvField = field;
    select.setAttribute("aria-label", tKey(`phase2.column.${field}`));
    select.dataset.i18nAriaLabel = `phase2.column.${field}`;
    const blank = document.createElement("option"); blank.value = ""; blank.dataset.i18n = "phase2.unmapped"; blank.textContent = tKey("phase2.unmapped"); select.append(blank);
    for (const header of headers) {
      const option = document.createElement("option"); option.value = header; option.textContent = header; select.append(option);
    }
    select.value = headers.includes(field) ? field : "";
    select.addEventListener("change", () => {
      state.csvMappingDirty = true;
      state.rowsRevision++;
      state.rows = validateForApp(state.rows.map((row) => ({ ...row, bound: false, sourceRef: null, targetDirectory: null, status: "Binding required" })));
      renderPreview();
    });
    label.append(title, select); els.csvMappingFields.append(label);
  }
}

function applyCsvImport(mapped) {
  if (state.busy || state.pendingCsv === null) return;
  try {
    const columnMap = mapped ? Object.fromEntries([...els.csvMappingFields.querySelectorAll("select")].filter((select) => select.value).map((select) => [select.dataset.csvField, select.value])) : {};
    const values = Object.values(columnMap);
    if (new Set(values).size !== values.length) throw codedError("csvInvalid", tKey("phase2.mappingDuplicate"));
    commitCsvRows(parseCsvPlan(state.pendingCsv, columnMap));
  } catch (error) { renderPreview(); setStatusKey("status.importFailed", { message: error.message }); }
}

function renderCsvBinding() {
  els.csvBindingPanel.hidden = !state.importedPlan;
  if (!state.importedPlan) return;
  els.csvBindingSummary.textContent = tKey("phase2.bindingContext", {
    source: state.mode === "rename" ? state.sourceDirectoryHandle?.name || "-" : state.template?.path || "-",
    target: state.mode === "rename" ? state.sourceDirectoryHandle?.name || "-" : state.outputDirectory?.name || "-",
    mode: tKey(`mode.${state.mode}`), bound: state.rows.filter((row) => row.bound).length,
    total: state.rows.length, invalid: state.rows.filter((row) => row.importError).length
  });
  if (state.mode === "rename") {
    const referenced = new Set(state.rows.filter((row) => !row.importError).map((row) => row.sourcePath));
    const unused = state.sources.filter((source) => !referenced.has(source.path));
    if (unused.length) els.csvBindingSummary.textContent += ` ${tKey("phase2.unusedSources", { count: unused.length, names: unused.slice(0, 10).map((source) => source.name).join(", ") })}`;
  }
  els.csvErrorReport.replaceChildren();
  for (const row of state.rows) {
    if (!row.importError && (!row.bindingError || row.bound)) continue;
    const item = document.createElement("li");
    item.textContent = tKey("phase2.csvRowError", { record: row.importedRecord, name: row.sourceName,
      message: row.importError ? tKey(`phase2.csvReason.${row.importError.code || "fields"}`) : tKey("phase2.bindingMismatch") });
    els.csvErrorReport.append(item);
  }
}

function bindCsvPlan() {
  if (state.busy || !state.importedPlan) return;
  if (state.csvMappingDirty) { setStatusKey("phase2.mappingNeeded"); return; }
  const rows = bindImportedRows(state.rows, state);
  state.rowsRevision++;
  state.rows = validateForApp(rows);
  renderPreview();
  setStatusKey("review.csvBound", { bound: rows.filter((row) => row.bound).length, total: rows.length });
}

async function executeRows() {
  if (state.busy) return;
  if (!els.controlledWritesInput.checked) { setStatusKey("review.strictPolicy"); return; }
  setBatchBusy(true);
  try {
    await withWriteLock(async () => {
      state.rows = await revalidateWithFilesystem(state.rows);
      renderPreview();
      const okRows = state.rows.filter(isReady);
      if (!okRows.length) { setStatusKey("status.noOkRows"); return; }
      const plan = await createExecutionPlan(okRows, { controlled: els.controlledWritesInput.checked });
      if (!window.confirm(`${tKey("status.confirmExecute", { count: plan.items.length })}\n\n${tKey("review.confirmControlled")}`)) return;
      const batch = createBatch(plan);
      state.batches.push(batch); state.activeBatch = batch; state.lastBatch = batch;
      await runBatch(plan, batch, (entry) => {
        const status = entry.state === "completed" ? "Done" : entry.state === "partial" ? "Partial" : entry.state === "cancelled" ? "Cancelled" : `Error: ${entry.error?.message || entry.state}`;
        updateRowStatus(entry.item.id, status, entry.error?.code ? { code: entry.error.code, params: {} } : null);
      });
      reconcileSources(batch);
      state.lastExecutionReport = batch.entries.map((entry) => ({ ...entry.item,
        result: entry.state === "completed" ? "Done" : entry.state, message: entry.error?.message || "", timestamp: batch.createdAt
      }));
      const done = batch.entries.filter((entry) => entry.state === "completed").length;
      setStatusKey("status.executionDone", { done, failed: batch.entries.length - done });
    });
  } catch (error) { setStatusKey("review.operationStopped", { message: error.message }); }
  finally {
    state.activeBatch = null; setBatchBusy(false);
    updateUndoAvailability(); updateExecutionLogAvailability(); renderAll();
  }
}

async function undoLastBatch() {
  if (state.busy) return;
  const batch = [...state.batches].reverse().find((candidate) => recoverableEntries(candidate).length);
  if (!batch) { setStatusKey("status.undoNothing"); return; }
  if (!els.controlledWritesInput.checked) { setStatusKey("review.strictPolicy"); return; }
  setBatchBusy(true);
  try {
    await withWriteLock(async () => {
      const before = recoverableEntries(batch).length;
      if (!window.confirm(`${tKey("status.undoConfirm", { count: before })}\n\n${tKey("review.confirmControlled")}`)) return;
      await undoBatch(batch, { controlled: true });
      reconcileRecoveryDependencies(state.batches, batch);
      reconcileSources(batch);
      for (const entry of batch.entries) {
        if (entry.undo === "completed") updateRowStatus(entry.item.id, "Undone");
        else if (entry.undoError) updateRowStatus(entry.item.id, "Partial");
      }
      state.lastExecutionReport = batch.entries.map((entry) => ({ ...entry.item, action: `Undo ${entry.item.action}`,
        result: entry.undo, message: entry.undoError?.message || "", timestamp: new Date().toISOString()
      }));
      const failed = recoverableEntries(batch).length;
      setStatusKey("status.undoDone", { done: before - failed, failed });
    });
  } catch (error) { setStatusKey("review.operationStopped", { message: error.message }); }
  finally { setBatchBusy(false); updateUndoAvailability(); updateExecutionLogAvailability(); renderAll(); }
}

function setBatchBusy(busy) {
  state.busy = busy;
  window.clearTimeout(state.livePreviewTimer);
  for (const control of document.querySelectorAll("button,input,select,textarea")) {
    if (busy) {
      control.dataset.batchDisabled = String(control.disabled);
      control.disabled = control !== els.cancelBatchButton && control !== els.exportRecoveryButton;
    } else if ("batchDisabled" in control.dataset) {
      control.disabled = control.dataset.batchDisabled === "true";
      delete control.dataset.batchDisabled;
    }
  }
  els.cancelBatchButton.hidden = !busy;
}

function reconcileSources(batch) {
  for (const entry of batch.entries) {
    if (entry.item.action !== "Rename" || !entry.sourceDeleted) continue;
    const undone = entry.undo === "completed";
    const name = undone ? entry.item.sourceName : entry.item.targetName;
    const handle = undone ? entry.undoCreatedHandle : entry.targetHandle;
    state.sources = state.sources.map((source) => source.ref?.fileHandle === entry.item.sourceRef.fileHandle || source.ref?.fileHandle === entry.targetHandle
      ? { ...source, name, path: `${source.folder}/${name}`, ref: { ...source.ref, fileHandle: handle } } : source);
    state.overrides.delete(entry.item.id);
  }
}

function updateUndoAvailability() {
  els.undoButton.hidden = !state.batches.some((batch) => recoverableEntries(batch).length);
  els.undoButton.disabled = state.busy;
  els.exportRecoveryButton.hidden = state.batches.length === 0;
}

function exportExecutionLog() {
  if (!state.lastExecutionReport || state.lastExecutionReport.length === 0) {
    setStatusKey("status.noExecutionLog");
    return;
  }
  const csv = executionLogToCsv(state.lastExecutionReport);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  downloadBlob(blob, `rename-log-${stamp}.csv`);
  setStatusKey("status.logExported");
}

function updateExecutionLogAvailability() {
  els.exportLogButton.hidden = state.lastExecutionReport.length === 0;
}

function updateRowStatus(id, status, statusDetail = null) {
  state.rowsRevision++;
  state.rows = state.rows.map((row) => row.id === id ? normalizeRowStatus({ ...row, status, statusDetail, terminal: true }) : row);
}

function scopedSources() {
  return filterSources(state.sources, state.scope);
}

function resetScope() {
  state.scope = { ...EMPTY_SCOPE, excludedExtensions: [] };
  els.scopeIncludeInput.value = "";
  els.scopeExcludeInput.value = "";
}

function onScopeChanged() {
  // A narrowed scope means the existing rows no longer describe what would run.
  resetPreviewRows();
  renderAll();
  schedulePreview();
}

function toggleExtension(ext) {
  const excluded = new Set(state.scope.excludedExtensions);
  if (excluded.has(ext)) {
    excluded.delete(ext);
  } else {
    excluded.add(ext);
  }
  state.scope.excludedExtensions = [...excluded];
  onScopeChanged();
}

function renderScope() {
  // Filtering by name/extension only makes sense for a set of source files; copy mode works
  // from a single template.
  const applicable = state.mode === "rename" && state.sources.length > 0;
  els.scopeStrip.hidden = !applicable;
  if (!applicable) {
    return;
  }

  const total = state.sources.length;
  const scoped = scopedSources().length;
  const active = isScopeActive(state.scope);
  const conditions = describeScope();
  els.scopeSummary.textContent = active
    ? `${tKey("scope.summaryFiltered", { total, scoped })}${conditions ? ` ${conditions}` : ""}`
    : tKey("scope.summaryAll", { total });
  els.clearScopeButton.disabled = !active;

  const excluded = new Set(state.scope.excludedExtensions);
  els.extensionChips.innerHTML = "";
  for (const { ext, count } of summarizeExtensions(state.sources)) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "extension-chip";
    chip.dataset.ext = ext;
    chip.dataset.active = String(!excluded.has(ext));
    chip.setAttribute("aria-pressed", String(!excluded.has(ext)));
    const label = document.createElement("span");
    label.textContent = ext || tKey("scope.noExtension");
    const badge = document.createElement("b");
    badge.textContent = String(count);
    chip.append(label, badge);
    chip.addEventListener("click", () => toggleExtension(ext));
    els.extensionChips.append(chip);
  }
}

// Plain-language list of the active conditions, so the filter is readable without
// reverse-engineering it from the chip states.
function describeScope() {
  const parts = [];
  const excluded = new Set(state.scope.excludedExtensions);
  if (excluded.size > 0) {
    const kept = summarizeExtensions(state.sources)
      .filter(({ ext }) => !excluded.has(ext))
      .map(({ ext }) => ext || tKey("scope.noExtension"));
    parts.push(kept.length > 0
      ? tKey("scope.condExtensions", { list: kept.join("、") })
      : tKey("scope.condNoExtensions"));
  }
  const include = String(state.scope.include || "").trim();
  if (include) {
    parts.push(tKey("scope.condInclude", { text: include }));
  }
  const exclude = String(state.scope.exclude || "").trim();
  if (exclude) {
    parts.push(tKey("scope.condExclude", { text: exclude }));
  }
  return parts.length > 0 ? tKey("scope.conditions", { list: parts.join("；") }) : "";
}

function renderAll() {
  renderFileSummary();
  renderScope();
  renderCapability();
  renderRules();
  renderPreview();
  renderSample();
}

// Single source of truth for "can this setup actually write to disk?". Execution needs a
// handle obtained from a directory picker; files added via the file input or drag-and-drop
// carry no handle and can only ever be previewed. `applyExecutionLimits` enforces the same
// rule per row -- this function is what lets the UI say so *before* any rules are built.
function sourceCapability() {
  if (state.mode === "copy") {
    if (!state.template) {
      return { state: "empty", titleKey: "capability.copyEmptyTitle", detailKey: "capability.copyEmptyDetail" };
    }
    if (!state.outputDirectory?.handle) {
      return {
        state: "preview",
        titleKey: "capability.copyPreviewTitle",
        // On a browser without the File System Access API, "pick an output folder" is advice
        // the user cannot act on, so say what is actually true instead.
        detailKey: hasFileSystemAccess ? "capability.copyPreviewDetail" : "capability.browserLimitedDetail"
      };
    }
    return {
      state: "ready",
      titleKey: "capability.copyReadyTitle",
      detailKey: "capability.copyReadyDetail",
      params: { name: state.outputDirectory.name }
    };
  }

  if (state.sources.length === 0) {
    return { state: "empty", titleKey: "capability.renameEmptyTitle", detailKey: "capability.renameEmptyDetail" };
  }
  if (!state.sourceDirectoryHandle) {
    return {
      state: "preview",
      titleKey: "capability.renamePreviewTitle",
      detailKey: hasFileSystemAccess ? "capability.renamePreviewDetail" : "capability.browserLimitedDetail"
    };
  }
  return {
    state: "ready",
    titleKey: "capability.renameReadyTitle",
    detailKey: "capability.renameReadyDetail",
    params: { name: state.sourceDirectoryHandle.name }
  };
}

function renderCapability() {
  const capability = sourceCapability();
  const params = capability.params || {};
  els.sourceCapability.dataset.state = capability.state;
  const strict = capability.state === "ready" && !els.controlledWritesInput.checked;
  els.capabilityTitle.textContent = tKey(strict ? "review.boundReady" : capability.titleKey, params);
  els.capabilityDetail.textContent = tKey(strict ? "review.strictPolicy" : capability.detailKey, params);

  // Executing is only meaningful once a real directory handle exists, so the button stays
  // disabled (with the reason on hover) instead of failing after the user commits to it.
  const canExecute = capability.state === "ready" && els.controlledWritesInput.checked && !state.busy;
  els.executeButton.disabled = !canExecute;
  els.executeButton.title = canExecute ? "" : tKey(capability.state === "ready" ? "review.strictPolicy" : capability.detailKey, params);
}

function renderFileSummary() {
  if (state.mode === "copy") {
    els.templateName.value = state.template?.name || "";
    els.outputFolderName.value = state.outputDirectory?.name || "";
    const count = Number.parseInt(els.copyCount.value, 10) || 0;
    els.fileSummary.textContent = state.template
      ? tKey("file.copyReady", { count })
      : tKey("file.copyPrompt");
    return;
  }

  els.fileSummary.textContent = state.sources.length
    ? tKey("file.loaded", { count: state.sources.length })
    : tKey("file.none");

  els.sourceList.innerHTML = "";
  if (state.sources.length === 0) {
    els.sourceList.textContent = tKey("empty.sources");
    return;
  }
  const inScope = new Set(scopedSources().map((source) => source.key));
  const fragment = document.createDocumentFragment();
  for (const source of state.sources.slice(0, 18)) {
    const item = document.createElement("span");
    item.textContent = source.name;
    // Filtered-out files stay listed so the filter reads as "set aside", not "deleted".
    if (!inScope.has(source.key)) {
      item.classList.add("is-out-of-scope");
      item.title = tKey("scope.outOfScope");
    }
    fragment.append(item);
  }
  if (state.sources.length > 18) {
    const item = document.createElement("span");
    item.textContent = tKey("file.more", { count: state.sources.length - 18 });
    fragment.append(item);
  }
  els.sourceList.append(fragment);
}

function sampleName() {
  return scopedSources()[0]?.name || state.template?.name || SAMPLE_FALLBACK;
}

// Per-rule before -> after for the first in-scope file. Each entry starts from the previous
// rule's output, so the cards read as a chain and show what that one rule contributes --
// unlike the draft sample strip, which only reflects the rule currently being edited.
// Disabled rules are skipped without advancing the chain, matching how the preview runs.
function ruleChainPreviews() {
  return traceRulesToName(sampleName(), state.rules, 0, parseValueLines(els.valueListInput.value), state.previewTime).steps.map((step) => ({
    ...step, detail: step.error ? errorDetail(step.error) : null, message: step.error?.message
  }));
}

function renderRules() {
  const chain = ruleChainPreviews();
  els.ruleList.innerHTML = "";
  if (state.rules.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty-list";
    empty.textContent = tKey("empty.rules");
    els.ruleList.append(empty);
    return;
  }

  state.rules.forEach((rule, index) => {
    const item = document.createElement("li");
    item.className = "rule-item";
    item.draggable = true;
    item.dataset.index = String(index);
    if (rule.enabled === false) {
      item.classList.add("is-disabled");
    }

    const enable = document.createElement("input");
    enable.type = "checkbox";
    enable.className = "rule-enable";
    enable.checked = rule.enabled !== false;
    enable.title = tKey("tooltip.toggleRule");
    enable.addEventListener("change", () => toggleRuleEnabled(index, enable.checked));

    const summary = document.createElement("div");
    summary.className = "rule-summary";
    summary.innerHTML = `<strong>${index + 1}. ${escapeHtml(ruleTargetLabel(rule.target))}</strong><span>${escapeHtml(describeRule(rule))}</span>`;
    summary.append(rulePreviewNode(chain[index]));

    const actions = document.createElement("div");
    actions.className = "rule-actions";

    const up = document.createElement("button");
    up.type = "button";
    up.className = "icon-button rule-up";
    up.textContent = "▲";
    up.title = tKey("tooltip.moveUp");
    up.disabled = index === 0;
    up.addEventListener("click", () => moveRule(index, index - 1));

    const down = document.createElement("button");
    down.type = "button";
    down.className = "icon-button rule-down";
    down.textContent = "▼";
    down.title = tKey("tooltip.moveDown");
    down.disabled = index === state.rules.length - 1;
    down.addEventListener("click", () => moveRule(index, index + 1));

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "icon-button rule-remove";
    remove.textContent = tKey("button.removeRule");
    remove.addEventListener("click", () => {
      state.rules.splice(index, 1);
      resetPreviewRows();
      renderAll();
      schedulePreview();
      setStatusKey("status.ruleRemoved");
    });

    actions.append(up, down, remove);

    item.addEventListener("dragstart", (event) => {
      state.ruleDragIndex = index;
      item.classList.add("dragging");
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
      }
    });
    item.addEventListener("dragend", () => {
      item.classList.remove("dragging");
      state.ruleDragIndex = null;
    });
    item.addEventListener("dragover", (event) => {
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "move";
      }
    });
    item.addEventListener("drop", (event) => {
      event.preventDefault();
      const from = state.ruleDragIndex;
      if (from === null || from === undefined || from === index) {
        return;
      }
      moveRule(from, index);
    });

    item.append(enable, summary, actions);
    els.ruleList.append(item);
  });
}

function rulePreviewNode(entry) {
  const node = document.createElement("span");
  node.className = "rule-preview";

  if (!entry || entry.disabled) {
    node.dataset.kind = "disabled";
    node.textContent = tKey("rule.previewDisabled");
    return node;
  }
  if (entry.blocked) {
    node.dataset.kind = "error";
    node.textContent = tKey("phase2.traceBlocked");
    return node;
  }
  if (entry.detail || entry.message) {
    node.dataset.kind = "error";
    node.textContent = entry.detail?.code
      ? tKey(`error.${entry.detail.code}`, entry.detail.params || {})
      : entry.message;
    return node;
  }

  node.dataset.kind = entry.before === entry.after ? "nochange" : "change";
  const before = document.createElement("b");
  before.textContent = entry.before;
  const arrow = document.createElement("i");
  arrow.textContent = "→";
  const after = document.createElement("b");
  after.textContent = entry.after;
  node.append(before, arrow, after);
  if (entry.before === entry.after) {
    node.title = tKey("rule.previewNoChange");
  }
  return node;
}

function toggleRuleEnabled(index, enabled) {
  const rule = state.rules[index];
  if (!rule) {
    return;
  }
  rule.enabled = enabled;
  resetPreviewRows();
  renderAll();
  schedulePreview();
  setStatusKey(enabled ? "status.ruleEnabled" : "status.ruleDisabled");
}

function moveRule(from, to) {
  if (to < 0 || to >= state.rules.length || from === to) {
    return;
  }
  const [moved] = state.rules.splice(from, 1);
  state.rules.splice(to, 0, moved);
  resetPreviewRows();
  renderAll();
  schedulePreview();
  setStatusKey("status.ruleReordered");
}

function renderPreview() {
  renderCsvBinding();
  els.bindCsvButton.hidden = !state.importedPlan;
  els.newPreviewButton.hidden = !state.importedPlan;
  els.targetFolderInput.value = state.mode === "copy" ? state.outputDirectory?.name || "" : state.sourceDirectoryHandle?.name || "";
  els.previewBody.innerHTML = "";
  const counts = summarizeRows();
  renderExecutionSummary(counts);
  // The counts always describe the whole batch, never the filtered view. When a view filter
  // hides rows, say so explicitly -- otherwise someone could search, see three rows, and
  // press execute expecting only those three to run.
  const shown = filterVisibleRows(state.rows).length;
  const summary = state.rows.length
    ? tKey("preview.summary", { total: state.rows.length, ok: counts.ok, blocked: counts.blocked })
    : tKey("preview.none");
  els.previewSummary.textContent = state.rows.length && isViewFiltered()
    ? `${summary} ${tKey("preview.filteredNote", { shown, total: state.rows.length })}`
    : summary;

  renderLegend(counts);

  if (state.rows.length === 0) {
    const row = document.createElement("tr");
    row.innerHTML = `<td colspan="7" class="empty-table">${escapeHtml(tKey("empty.preview"))}</td>`;
    els.previewBody.append(row);
    return;
  }

  const visibleRows = filterVisibleRows(state.rows);

  if (visibleRows.length === 0) {
    const row = document.createElement("tr");
    row.innerHTML = `<td colspan="7" class="empty-table">${escapeHtml(tKey("empty.filteredRows"))}</td>`;
    els.previewBody.append(row);
    return;
  }

  for (const row of visibleRows) {
    const tr = document.createElement("tr");
    tr.dataset.status = statusKind(row);
    tr.dataset.excluded = String(state.excludedRows.has(row.id));

    const selected = document.createElement("input");
    selected.type = "checkbox";
    selected.checked = state.selectedRows.has(row.id);
    selected.disabled = state.busy || row.terminal;
    selected.setAttribute("aria-label", tKey("review.selectRow", { name: row.sourceName }));
    selected.addEventListener("change", () => {
      if (selected.checked) {
        state.selectedRows.add(row.id);
        els.targetFolderInput.value = row.targetFolder;
      } else {
        state.selectedRows.delete(row.id);
      }
    });

    const targetName = document.createElement("input");
    targetName.type = "text";
    targetName.value = row.targetName;
    targetName.disabled = state.busy || row.terminal;
    targetName.setAttribute("aria-label", tKey("review.targetRow", { name: row.sourceName }));
    targetName.addEventListener("change", () => {
      updateRow(row.id, {
        targetName: targetName.value,
        status: "OK"
      });
    });

    const targetFolder = document.createElement("input");
    targetFolder.type = "text";
    targetFolder.value = row.targetFolder;
    targetFolder.readOnly = true;
    targetFolder.setAttribute("aria-label", tKey("review.folderRow", { name: row.sourceName }));

    tr.append(
      cellWith(selected),
      textCell(row.no),
      textCell(tKey(`action.${row.action}`)),
      diffCell(row),
      cellWith(targetName),
      cellWith(targetFolder),
      statusCell(row)
    );
    els.previewBody.append(tr);
  }
}

// Inline diff of source -> target: unchanged text plain, the replaced span struck through,
// the new span highlighted. Reading two full names side by side does not scale, and this is
// the column a user scans before trusting a 100-row batch.
function diffCell(row) {
  const td = document.createElement("td");
  td.className = "diff-cell";
  td.title = row.sourcePath || row.sourceName;

  if (state.showFullPath) {
    const folder = document.createElement("span");
    folder.className = "diff-folder";
    folder.textContent = `${joinDisplayPath(getFolderPart(row), "")}`;
    td.append(folder);
  }

  const { prefix, removed, added, suffix } = diffSpan(row.sourceName, row.targetName);
  if (!removed && !added) {
    const plain = document.createElement("span");
    plain.textContent = row.sourceName;
    td.append(plain);
    td.dataset.changed = "false";
    return td;
  }

  td.dataset.changed = "true";
  td.append(document.createTextNode(prefix));
  if (removed) {
    const del = document.createElement("del");
    del.textContent = removed;
    td.append(del);
  }
  if (added) {
    const ins = document.createElement("ins");
    ins.textContent = added;
    td.append(ins);
  }
  td.append(document.createTextNode(suffix));
  return td;
}

function getFolderPart(row) {
  const path = row.sourcePath || "";
  const index = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return index > 0 ? path.slice(0, index) : "";
}

// View-only narrowing: status bucket plus a free-text match on either name. Never used to
// decide what executes -- see the note on state.statusFilter.
function filterVisibleRows(rows) {
  const needle = state.rowSearch.trim().toLowerCase();
  return rows.filter((row) => {
    if (state.statusFilter && statusKind(row) !== state.statusFilter) {
      return false;
    }
    if (!needle) {
      return true;
    }
    return `${row.sourceName} ${row.targetName}`.toLowerCase().includes(needle);
  });
}

function isViewFiltered() {
  return Boolean(state.statusFilter) || state.rowSearch.trim() !== "";
}

function toggleExclusion(exclude) {
  if (state.busy) return;
  if (state.selectedRows.size === 0) {
    setStatusKey("status.noSelection");
    return;
  }
  let changed = 0;
  for (const id of state.selectedRows) {
    if (exclude ? !state.excludedRows.has(id) : state.excludedRows.has(id)) {
      changed += 1;
    }
    if (exclude) {
      state.excludedRows.add(id);
    } else {
      state.excludedRows.delete(id);
    }
  }
  // Re-run validation so an un-excluded row gets its real status back.
  state.rows = validateForApp(state.rows);
  renderPreview();
  setStatusKey(exclude ? "status.rowsExcluded" : "status.rowsIncluded", { count: changed });
}

function renderLegend(counts) {
  els.legendCountOk.textContent = String(counts.ok);
  els.legendCountWarn.textContent = String(counts.blocked - counts.error);
  els.legendCountError.textContent = String(counts.error);
  for (const chip of els.statusLegend.querySelectorAll(".legend-chip")) {
    const active = state.statusFilter === chip.dataset.filter;
    chip.setAttribute("aria-pressed", String(active));
    chip.dataset.active = String(active);
  }
}

function toggleStatusFilter(filter) {
  state.statusFilter = state.statusFilter === filter ? null : filter;
  renderPreview();
  setStatusKey(state.statusFilter ? "status.rowFilterOn" : "status.rowFilterOff", {
    kind: tKey(`safety.${filter === "warn" ? "blocked" : filter}`)
  });
}

function renderExecutionSummary(counts = summarizeRows()) {
  els.executionSummary.textContent = state.rows.length
    ? tKey("review.summary", counts)
    : tKey("safety.none");
}

function updateRow(id, patch) {
  if (state.busy) return;
  if (patch.targetName !== undefined) state.overrides.set(id, { targetName: patch.targetName });
  state.rowsRevision++;
  state.rows = validateForApp(state.rows.map((row) => row.id === id ? {
    ...row, ...patch, manual: true, targetExists: false, filesystemError: null, statusDetail: null, terminal: false, needsCheck: true
  } : row));
  renderPreview();
}

function validateForApp(rows) {
  return applyExecutionLimits(validateRows(attachBindings(rows, state), { excludedIds: state.excludedRows })).map(normalizeRowStatus);
}

function applyExecutionLimits(rows) {
  return rows.map((row) => {
    if (row.terminal) return row;
    // Checked first and regardless of the underlying status: the user said "not this one",
    // and that answer should not be buried behind another message. The real status is
    // re-derived if the row is put back in.
    if (state.excludedRows.has(row.id)) {
      return { ...row, status: "Excluded" };
    }
    if (!isReady(row)) {
      return row;
    }
    if (row.action === "Rename" && row.targetFolderKey !== "source") {
      return { ...row, status: "Source folder only" };
    }
    if (row.action === "Rename" && !row.sourceRef?.directoryHandle) {
      return { ...row, status: "Preview only" };
    }
    if (row.action === "Copy" && !state.outputDirectory?.handle) {
      return { ...row, status: "Output permission needed" };
    }
    if (row.needsCheck) return { ...row, status: "Needs check" };
    return row;
  });
}

function updatePet() {
  const enabled = state.settings.petEnabled;
  const pet = PETS.find((item) => item.id === state.settings.petType);
  els.petLayer.hidden = !enabled;
  els.petCompanion.dataset.pet = state.settings.petType;
  els.petCompanion.dataset.motion = state.settings.petMotion;
  els.petCompanion.classList.toggle("has-image", Boolean(pet?.spriteBase));
  els.petImage.hidden = !pet?.spriteBase;
  state.pet.action = state.pet.dragging ? "panic-held" : "idle";
  renderPetSprite();
  els.petCompanion.setAttribute("aria-label", tKey(state.settings.petType ? `pet.${state.settings.petType}` : "settings.pet"));
  if (enabled) {
    if (state.settings.petMotion === "smart") {
      snapPetToSurface(canUseSmartTravel());
      chooseSmartWalkTarget(performance.now(), true);
    } else {
      clampPetPosition();
    }
    renderPetPosition();
    scheduleNextPetAction(performance.now(), true);
    scheduleNextPetDialogue(performance.now(), true);
    startPetLoop();
  } else if (state.pet.frame) {
    cancelAnimationFrame(state.pet.frame);
    state.pet.frame = null;
    clearTimeout(state.pet.bubbleTimer);
    els.petBubble.dataset.show = "false";
  }
}

function startPetLoop() {
  if (state.pet.frame) {
    return;
  }
  state.pet.lastTime = performance.now();
  state.pet.frame = requestAnimationFrame(tickPet);
}

function tickPet(time) {
  state.pet.frame = null;
  if (!state.settings.petEnabled) {
    return;
  }
  const delta = Math.min(48, time - state.pet.lastTime);
  state.pet.lastTime = time;
  if (!state.pet.dragging) {
    if (state.settings.petMotion === "smart") {
      updateSmartPetMotion(time, delta);
    } else {
      updatePetAction(time);
      state.pet.x += state.pet.vx * delta;
      state.pet.y += state.pet.vy * delta;
      bouncePet();
    }
    updatePetDialogue(time);
    renderPetPosition();
  }
  state.pet.frame = requestAnimationFrame(tickPet);
}

function updateSmartPetMotion(time, delta) {
  if (state.pet.action === "cheer" && time < state.pet.actionUntil) {
    return;
  }
  if (state.pet.action === "cheer" && time >= state.pet.actionUntil) {
    els.petCompanion.classList.remove("is-reacting");
    setPetAction("walk");
  }

  if (["portal", "copter", "rope"].includes(state.pet.motionPhase)) {
    updateSmartTransition(time);
    return;
  }

  if (time >= state.pet.nextActionAt) {
    const destination = pickSmartDestination();
    const sameSurface = Math.abs(destination.y - state.pet.surfaceY) < 4;
    if (!sameSurface && canUseSmartTravel()) {
      startSmartTransition(pickSmartTransition(), destination, time);
      scheduleNextPetAction(time);
      return;
    }
    state.pet.targetX = destination.x;
    state.pet.targetY = destination.y;
    scheduleNextPetAction(time);
  }

  const dx = state.pet.targetX - state.pet.x;
  if (Math.abs(dx) <= 2) {
    chooseSmartWalkTarget(time);
    setPetAction("idle");
    return;
  }
  state.pet.facing = dx < 0 ? -1 : 1;
  state.pet.x += Math.sign(dx) * Math.min(Math.abs(dx), delta * 0.045);
  state.pet.y = state.pet.surfaceY;
  setPetAction("walk");
}

function chooseSmartWalkTarget(time, soon = false) {
  const surface = nearestPetSurface();
  state.pet.surfaceY = surface.y;
  state.pet.targetY = surface.y;
  state.pet.targetX = randomBetween(surface.minX, surface.maxX);
  scheduleNextPetAction(time, soon);
}

function pickSmartDestination() {
  const surfaces = petSurfaces(canUseSmartTravel());
  const currentY = state.pet.surfaceY || nearestPetSurface().y;
  const otherSurfaces = surfaces.filter((surface) => Math.abs(surface.y - currentY) > 24);
  const surface = otherSurfaces.length > 0 && Math.random() < 0.52
    ? otherSurfaces[Math.floor(Math.random() * otherSurfaces.length)]
    : nearestPetSurface();
  return {
    x: randomBetween(surface.minX, surface.maxX),
    y: surface.y
  };
}

function pickSmartTransition() {
  const choices = ["portal", "copter", "rope"].filter((kind) => kind !== state.pet.motionKind);
  return choices[Math.floor(Math.random() * choices.length)] || "portal";
}

function startSmartTransition(kind, destination, time) {
  state.pet.motionPhase = kind;
  state.pet.motionKind = kind;
  state.pet.motionStartedAt = time;
  state.pet.motionDuration = PET_ACTION_DURATIONS[kind];
  state.pet.motionUntil = time + state.pet.motionDuration;
  state.pet.motionSwitched = false;
  state.pet.startX = state.pet.x;
  state.pet.startY = state.pet.y;
  state.pet.endX = destination.x;
  state.pet.endY = destination.y;
  els.petCompanion.dataset.travel = kind;
  setPetAction(kind);
}

function updateSmartTransition(time) {
  const progress = Math.min(1, (time - state.pet.motionStartedAt) / state.pet.motionDuration);
  const eased = easeInOut(progress);

  if (state.pet.motionPhase === "portal") {
    if (!state.pet.motionSwitched && progress >= 0.48) {
      state.pet.x = state.pet.endX;
      state.pet.y = state.pet.endY;
      state.pet.motionSwitched = true;
    }
  } else if (state.pet.motionPhase === "copter") {
    state.pet.x = lerp(state.pet.startX, state.pet.endX, eased);
    const lift = Math.sin(progress * Math.PI) * 72;
    state.pet.y = lerp(state.pet.startY, state.pet.endY, eased) - lift;
    state.pet.facing = state.pet.endX < state.pet.startX ? -1 : 1;
  } else if (state.pet.motionPhase === "rope") {
    state.pet.x = lerp(state.pet.startX, state.pet.endX, eased);
    state.pet.y = lerp(state.pet.startY, state.pet.endY, eased);
    state.pet.facing = state.pet.endX < state.pet.startX ? -1 : 1;
  }

  if (progress >= 1) {
    state.pet.x = state.pet.endX;
    state.pet.y = state.pet.endY;
    state.pet.surfaceY = state.pet.endY;
    state.pet.motionPhase = "walk";
    delete els.petCompanion.dataset.travel;
    chooseSmartWalkTarget(time);
    setPetAction("walk");
  }
}

function updatePetAction(time) {
  if (state.pet.action !== "idle" && time >= state.pet.actionUntil) {
    setPetAction("idle");
    scheduleNextPetAction(time);
  }
  if (state.pet.action === "idle" && time >= state.pet.nextActionAt) {
    const action = pickRandomPetAction();
    setPetAction(action);
    state.pet.actionUntil = time + PET_ACTION_DURATIONS[action];
    if (action === "idle") {
      scheduleNextPetAction(state.pet.actionUntil);
    }
  }
}

function pickRandomPetAction() {
  const options = PET_RANDOM_ACTIONS.filter((action) => action !== state.pet.lastRandomAction);
  const action = options[Math.floor(Math.random() * options.length)] || "hop";
  state.pet.lastRandomAction = action;
  return action;
}

function scheduleNextPetAction(time, soon = false) {
  state.pet.nextActionAt = time + (soon ? 1200 : 4500 + Math.random() * 4500);
}

function scheduleNextPetDialogue(time, soon = false) {
  state.pet.nextDialogueAt = time + (soon ? 2800 + Math.random() * 2600 : 8500 + Math.random() * 11000);
}

function updatePetDialogue(time) {
  if (time < state.pet.nextDialogueAt || els.petBubble.dataset.show === "true") {
    return;
  }
  showPetDialogue();
  scheduleNextPetDialogue(time);
}

function showPetDialogue() {
  const lines = PET_DIALOGUES[state.settings.petType] || PET_DIALOGUES[DEFAULT_SETTINGS.petType] || [];
  if (lines.length === 0) {
    return;
  }
  const choices = lines.filter((line) => line !== state.pet.lastDialogue);
  const line = choices[Math.floor(Math.random() * choices.length)] || lines[0];
  state.pet.lastDialogue = line;
  els.petBubble.textContent = line;
  els.petBubble.dataset.show = "true";
  clearTimeout(state.pet.bubbleTimer);
  state.pet.bubbleTimer = window.setTimeout(() => {
    els.petBubble.dataset.show = "false";
  }, 4200);
}

function setPetAction(action) {
  if (state.pet.action === action) {
    return;
  }
  state.pet.action = action;
  renderPetSprite();
}

function renderPetSprite() {
  const pet = PETS.find((item) => item.id === state.settings.petType);
  els.petCompanion.dataset.action = state.pet.action;
  if (!pet?.spriteBase) {
    els.petImage.removeAttribute("src");
    return;
  }
  const action = pet.smart || ["idle", "hop", "cheer", "stretch", "spin", "panic-held"].includes(state.pet.action)
    ? state.pet.action
    : "idle";
  els.petImage.src = `${pet.spriteBase}-${action}.png`;
}

function bouncePet() {
  const bounds = petBounds();
  if (state.pet.x <= bounds.minX || state.pet.x >= bounds.maxX) {
    state.pet.vx *= -1;
  }
  if (state.pet.y <= bounds.minY || state.pet.y >= bounds.maxY) {
    state.pet.vy *= -1;
  }
  clampPetPosition();
}

function clampPetPosition() {
  const bounds = petBounds();
  state.pet.x = Math.max(bounds.minX, Math.min(bounds.maxX, state.pet.x));
  state.pet.y = Math.max(bounds.minY, Math.min(bounds.maxY, state.pet.y));
}

function petBounds() {
  const size = 92;
  return {
    minX: 10,
    minY: 92,
    maxX: Math.max(10, window.innerWidth - size - 10),
    maxY: Math.max(110, window.innerHeight - size - 52)
  };
}

function petSurfaces(allowPanels = canUseSmartTravel()) {
  const size = 92;
  const bounds = petBounds();
  const surfaces = [{
    id: "floor",
    minX: bounds.minX,
    maxX: bounds.maxX,
    y: bounds.maxY
  }];

  if (!allowPanels) {
    return surfaces;
  }

  document.querySelectorAll(".panel").forEach((panel, index) => {
    const rect = panel.getBoundingClientRect();
    const minX = Math.max(bounds.minX, rect.left + 12);
    const maxX = Math.min(bounds.maxX, rect.right - size - 12);
    const y = rect.top - size + 12;
    if (maxX - minX >= 120 && y >= bounds.minY && y <= bounds.maxY - 56) {
      surfaces.push({ id: `panel-${index}`, minX, maxX, y });
    }
  });

  return surfaces;
}

function nearestPetSurface(allowPanels = canUseSmartTravel()) {
  const surfaces = petSurfaces(allowPanels);
  return surfaces.reduce((closest, surface) => {
    return Math.abs(surface.y - state.pet.y) < Math.abs(closest.y - state.pet.y) ? surface : closest;
  }, surfaces[0]);
}

function snapPetToSurface(allowPanels = canUseSmartTravel()) {
  const surface = allowPanels ? nearestPetSurface(true) : petSurfaces(false)[0];
  state.pet.surfaceY = surface.y;
  state.pet.y = surface.y;
  state.pet.x = Math.max(surface.minX, Math.min(surface.maxX, state.pet.x));
}

function renderPetPosition() {
  const direction = state.pet.facing || (state.pet.vx < 0 ? -1 : 1);
  els.petCompanion.style.transform = `translate(${state.pet.x}px, ${state.pet.y}px)`;
  els.petCompanion.style.setProperty("--pet-facing", String(spriteFacingScale(direction)));
}

function canUseSmartTravel() {
  return state.settings.petType === "portal-file-mender";
}

function spriteFacingScale(direction) {
  return state.settings.petType === "portal-file-mender" ? -direction : direction;
}

function randomBetween(min, max) {
  return min + Math.random() * Math.max(1, max - min);
}

function lerp(start, end, amount) {
  return start + (end - start) * amount;
}

function easeInOut(amount) {
  return amount < 0.5 ? 2 * amount * amount : 1 - Math.pow(-2 * amount + 2, 2) / 2;
}

function startPetDrag(event) {
  if (!state.settings.petEnabled) {
    return;
  }
  event.preventDefault();
  state.pet.dragging = true;
  state.pet.justDragged = false;
  setPetAction("panic-held");
  const rect = els.petCompanion.getBoundingClientRect();
  state.pet.dragOffsetX = event.clientX - rect.left;
  state.pet.dragOffsetY = event.clientY - rect.top;
  els.petCompanion.classList.add("is-held");
  els.petCompanion.setPointerCapture(event.pointerId);
  els.petCompanion.addEventListener("pointermove", movePetDrag);
  els.petCompanion.addEventListener("pointerup", endPetDrag, { once: true });
  els.petCompanion.addEventListener("pointercancel", endPetDrag, { once: true });
}

function movePetDrag(event) {
  if (!state.pet.dragging) {
    return;
  }
  state.pet.justDragged = true;
  state.pet.x = event.clientX - state.pet.dragOffsetX;
  state.pet.y = event.clientY - state.pet.dragOffsetY;
  clampPetPosition();
  renderPetPosition();
}

function endPetDrag(event) {
  state.pet.dragging = false;
  state.pet.vx = (Math.random() > 0.5 ? 1 : -1) * (0.025 + Math.random() * 0.025);
  state.pet.vy = (Math.random() > 0.5 ? 1 : -1) * (0.018 + Math.random() * 0.02);
  state.pet.facing = state.pet.vx < 0 ? -1 : 1;
  els.petCompanion.classList.remove("is-held");
  delete els.petCompanion.dataset.travel;
  if (state.settings.petMotion === "smart") {
    snapPetToSurface(canUseSmartTravel());
    chooseSmartWalkTarget(performance.now(), true);
  }
  setPetAction("idle");
  scheduleNextPetAction(performance.now(), true);
  els.petCompanion.removeEventListener("pointermove", movePetDrag);
  try {
    els.petCompanion.releasePointerCapture(event.pointerId);
  } catch {
    // Pointer capture may already be released by the browser.
  }
  window.setTimeout(() => {
    state.pet.justDragged = false;
  }, 120);
}

function reactToPet() {
  if (!state.settings.petEnabled || state.pet.justDragged) {
    return;
  }
  els.petCompanion.classList.remove("is-reacting");
  void els.petCompanion.offsetWidth;
  els.petCompanion.classList.add("is-reacting");
  setPetAction("cheer");
  state.pet.actionUntil = performance.now() + PET_ACTION_DURATIONS.cheer;
  els.petBubble.textContent = tKey(`pet.reaction.${state.settings.petType}`);
  els.petBubble.dataset.show = "true";
  clearTimeout(state.pet.bubbleTimer);
  state.pet.bubbleTimer = window.setTimeout(() => {
    els.petBubble.dataset.show = "false";
    els.petCompanion.classList.remove("is-reacting");
  }, 1800);
  scheduleNextPetDialogue(performance.now());
}

function renderSample() {
  const sample = sampleName();
  const base = sample.replace(/\.[^.]+$/, "");
  const ext = getFileName(sample).slice(base.length);
  const target = els.targetSelect.value;

  if (!["Segment", "Character"].includes(target)) {
    try { els.sampleOutput.textContent = applyRulesToName(sample, [readRuleForm()], 0, parseValueLines(els.valueListInput.value), state.previewTime); }
    catch { els.sampleOutput.textContent = sample; }
    return;
  } else if (target === "Segment") {
    const delimiter = els.delimiterInput.value;
    const parts = delimiter ? base.split(delimiter) : [base];
    const segmentNo = Number.parseInt(els.segmentInput.value, 10) || 1;
    const index = els.directionSelect.value === "FromEnd" ? parts.length - segmentNo : segmentNo - 1;
    if (index >= 0 && index < parts.length) {
      els.sampleOutput.innerHTML = parts.map((part, partIndex) => (
        partIndex === index ? `<mark>${escapeHtml(part || "(empty)")}</mark>` : escapeHtml(part)
      )).join(escapeHtml(delimiter)) + escapeHtml(ext);
      return;
    }
  } else {
    const start = Math.max(1, Number.parseInt(els.charStartInput.value, 10) || 1) - 1;
    const length = Math.max(1, Number.parseInt(els.charLengthInput.value, 10) || 1);
    if (start <= base.length) {
      els.sampleOutput.innerHTML = `${escapeHtml(base.slice(0, start))}<mark>${escapeHtml(base.slice(start, start + length) || "(insert)")}</mark>${escapeHtml(base.slice(start + length))}${escapeHtml(ext)}`;
      return;
    }
  }

  els.sampleOutput.textContent = sample;
}

function summarizeRows() { return rowCounts(state.rows); }

function describeRule(rule) {
  if (rule.target === "Replace") {
    return tKey("desc.replace", {
      find: rule.find,
      replaceWith: rule.replaceWith,
      mode: tKey(rule.useRegex ? "desc.regexOn" : "desc.regexOff")
    });
  }
  if (rule.target === "Case") {
    return tKey("desc.case", { mode: tKey(`option.${rule.caseMode || "upper"}`) });
  }
  if (rule.target === "Affix") {
    return tKey("desc.affix", {
      position: tKey(`option.${rule.affixPosition || "prefix"}`),
      text: rule.affixText
    });
  }
  if (rule.target === "Extension") {
    return tKey("desc.extension", { extension: rule.newExtension });
  }
  if (rule.target === "Cleanup") {
    return tKey("desc.cleanup", { mode: tKey(`option.${rule.cleanupMode || "trimSpaces"}`) });
  }
  const target = rule.target === "Segment"
    ? tKey("desc.segment", {
      delimiter: rule.delimiter,
      segmentNo: rule.segmentNo,
      direction: tKey(rule.fromEnd ? "desc.fromEnd" : "desc.fromStart")
    })
    : tKey("desc.character", { charStart: rule.charStart, charLength: rule.charLength });
  const value = rule.valueMode === "Static"
    ? tKey("desc.static", { value: rule.staticValue })
    : rule.valueMode === "List"
      ? tKey("desc.list")
      : rule.valueMode === "Delete"
        ? tKey("desc.delete")
        : tKey("desc.sequence", {
          mode: tKey(`option.${rule.valueMode === "SeqUp" ? "seqUp" : "seqDown"}`),
          start: rule.seqStart,
          step: rule.seqStep,
          pad: rule.pad
        });
  return `${target} ${value}`;
}

// The rule form and the rule cards name the same four targets, so both read the shared
// `option.*` labels instead of showing the internal enum value.
function ruleTargetLabel(target) {
  return tKey(`option.${String(target || "Segment").toLowerCase()}`);
}

function statusKind(status) {
  return rowBucket(status);
}

function textCell(text, title = "") {
  const td = document.createElement("td");
  td.textContent = text ?? "";
  if (title) {
    td.title = title;
  }
  return td;
}

function statusCell(row) {
  const td = document.createElement("td");
  const badge = document.createElement("span");
  badge.className = `status-pill ${statusKind(row)}`;
  badge.textContent = translateStatus(row);
  td.append(badge);

  // A blocked row is only useful if it says why in plain language and, where the fix is
  // mechanical, offers to apply it.
  const reasonKey = STATUS_REASONS[statusCode(row)];
  if (reasonKey) {
    const reason = document.createElement("p");
    reason.className = "status-reason";
    reason.textContent = tKey(reasonKey);
    td.append(reason);
  }

  const fix = ROW_FIXES[statusCode(row)];
  if (fix) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "fix-button";
    button.disabled = state.busy || row.terminal;
    button.textContent = tKey(fix.labelKey);
    button.addEventListener("click", () => applyRowFix(row.id, fix));
    td.append(button);
  }
  if (row.manual) {
    const marker = document.createElement("span");
    marker.className = "manual-marker";
    marker.textContent = tKey("review.manual");
    td.append(marker);
  }
  if (row.filesystemError) td.append(document.createTextNode(` (${row.filesystemError.name})`));
  if (row.importError) td.append(document.createTextNode(` (${row.importError.record}: ${tKey(`phase2.csvReason.${row.importError.code || "fields"}`)})`));
  return td;
}

function applyRowFix(id, fix) {
  const row = state.rows.find((candidate) => candidate.id === id);
  if (!row) {
    return;
  }

  let targetName = row.targetName;
  if (fix.kind === "sanitize") {
    targetName = sanitizeFilename(targetName);
  } else if (fix.kind === "escapeReserved") {
    targetName = escapeReservedName(targetName);
  } else if (fix.kind === "stripTrailing") {
    targetName = stripTrailingDotOrSpace(targetName);
  } else if (fix.kind === "autoNumber") {
    // Every other row's target is taken, plus whatever already exists on disk for this row.
    const taken = new Set(
      state.rows
        .filter((candidate) => candidate.id !== id)
        .map((candidate) => normalizeKey(joinDisplayPath(candidate.targetFolder, candidate.targetName)))
    );
    if (row.targetExists) {
      taken.add(normalizeKey(joinDisplayPath(row.targetFolder, row.targetName)));
    }
    targetName = nextAvailableName(row.targetName, taken, row.targetFolder);
  }

  if (targetName === row.targetName) {
    setStatusKey("status.fixNoChange");
    return;
  }
  // Clearing targetExists lets validateRows re-decide; the next disk recheck confirms it.
  updateRow(id, { targetName, status: "OK", targetExists: false });
  setStatusKey("status.fixApplied", { name: targetName });
}

function normalizeKey(path) {
  return String(path || "").replaceAll("\\", "/").toLowerCase();
}

function cellWith(node) {
  const td = document.createElement("td");
  td.append(node);
  return td;
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function setStatus(message) {
  els.statusText.textContent = message;
  els.persistenceWarning.hidden = storageAvailable();
}

function setStatusKey(key, params = {}) {
  setStatus(tKey(key, params));
}

function tKey(key, params = {}) {
  return t(state.settings.language, key, params);
}

// Non-error statuses are fixed strings with their own translation key. Error statuses keep an
// English `message` for CSV/log stability, so the readable text comes from `statusDetail`
// when the failure originated in our own code; errors from the browser have no code and fall
// back to the raw message.
function translateStatus(row) {
  const text = String(row?.status ?? "");
  if (statusCode(row) !== "failed") {
    return tKey(`status.${statusLabel(row)}`);
  }
  const detail = row?.statusDetail;
  const key = detail?.code ? `error.${detail.code}` : "";
  const translated = key ? tKey(key, detail.params || {}) : "";
  const body = translated && translated !== key ? translated : text.slice("Error:".length).trim();
  return `${tKey("status.error")}: ${body}`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
