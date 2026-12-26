// main.ts

import {invoke} from "@tauri-apps/api/core";

import {basicSetup} from "codemirror";
import {EditorState} from "@codemirror/state";
import {EditorView} from "@codemirror/view";

import {createCompareFeature} from "./features/compare";
import {createMarkdownPreviewFeature, destinationMode} from "./features/markdownPreview";
import {mustGetEl} from "./dom/refs";
import {
    clearEditor,
    focusInput,
    getEditorText,
    getSelectedText,
    hasSelection,
    setEditorText,
    updateCharCount,
} from "./editors/codemirror";
import {initEditorFontControls} from "./editors/editorFont";
import {
    getBatchHadError,
    setupListeners,
    startBatchListener,
    startOpenFileListener,
    stopBatchListener,
    stopOpenFileListener,
} from "./tauri/listeners";
import {getAppSettings, getCustomHeadingRegex, initAppSettings, isEditorLogEnabled,} from "./app/settings";
import {getCurrentConfigFromUi, TextCode, ZhoConfig} from "./app/config";
import {setupUnifiedDrop} from "./tauri/dragdrop";

import {initUiLanguage} from "./i18n/initUiLanguage";
import {formatCharCount, getRuntimeLabel} from "./i18n/runtimeLabels";
import {openUrl} from "@tauri-apps/plugin-opener";
import {getLocale, initThemeMode, format} from "./i18n";

import {DialogQuoteValidationResult, initDialogs, showQuoteValidationDialog} from "./dialog.ts";
import {initDictionary} from "./features/dictionary/dictionary";

initDialogs();

window.addEventListener("error", (e) => {
    console.error("JS error:", e.error || e.message);
});

document.addEventListener("DOMContentLoaded", async () => {
    await initDictionary();
    initAppSettings();
    initUiLanguage();
    const app = createApp();
    app.init();
    await initAboutVersion();
    initThemeMode();
});

document.querySelectorAll<HTMLElement>("[data-url]").forEach((el) => {
    el.addEventListener("click", async (e) => {
        e.preventDefault();

        const target = e.currentTarget as HTMLElement;
        const url = target.dataset.url;
        if (!url) return;

        try {
            await openUrl(url);
        } catch (err) {
            console.error("Failed to open URL:", err);
        }
    });
});

async function initAboutVersion() {
    try {
        const version = await invoke<string>("get_app_version");
        const el = document.getElementById("about-version")!;
        el.textContent = `v${version}`;
    } catch (err) {
        console.error("Failed to load app version:", err);
    }
}

function createApp() {
    // =========================================================
    // DOM REFS
    // =========================================================

    const editorLeftHost = mustGetEl<HTMLElement>("editor-left");
    const editorRightHost = mustGetEl<HTMLElement>("editor-right");
    const sourcePreviewHost = mustGetEl<HTMLElement>("source-preview-content");

    const cbCompare = mustGetEl<HTMLInputElement>("compare-toggle");

    // Config
    const rbS2t = mustGetEl<HTMLInputElement>("rb_st");
    const rbT2s = mustGetEl<HTMLInputElement>("rb_ts");
    const rbManual = mustGetEl<HTMLInputElement>("rb_manual");

    const cbPunctuation = mustGetEl<HTMLInputElement>("cb_punctuation");
    const cbRegionalTerms = mustGetEl<HTMLInputElement>("cb_regional_terms");

    const rbZhTw = mustGetEl<HTMLInputElement>("rb_zhtw");
    const rbStd = mustGetEl<HTMLInputElement>("rb_std");
    const rbZhHk = mustGetEl<HTMLInputElement>("rb_zhhk");

    const selectConfig = mustGetEl<HTMLSelectElement>("select_config");

    // Labels
    const lblInput = mustGetEl<HTMLElement>("lbl_input");
    const lblOutput = mustGetEl<HTMLElement>("lbl_output");
    const lblStatusBar = mustGetEl<HTMLElement>("lbl_status_bar");
    const lblCharCount = mustGetEl<HTMLElement>("lbl_char_count");

    // Main buttons
    const btnPaste = mustGetEl<HTMLButtonElement>("paste");
    const btnCopy = mustGetEl<HTMLButtonElement>("copy");
    const btnOpenFile = mustGetEl<HTMLButtonElement>("open-file");
    const btnSaveFile = mustGetEl<HTMLButtonElement>("save-file");
    const btnConvert = mustGetEl<HTMLButtonElement>("convert");
    const btnReflow = mustGetEl<HTMLButtonElement>("reflow");
    const btnNormCompat = mustGetEl<HTMLButtonElement>("norm-compat");
    const btnNormDialogQuotes = mustGetEl<HTMLButtonElement>("norm-dialog-quotes");
    const btnValidateSourceDialogQuotes = mustGetEl<HTMLButtonElement>("validate-source-dialog-quotes");
    const btnCurrentFile = mustGetEl<HTMLButtonElement>("current-file");
    const fileEncodingMenu = mustGetEl<HTMLElement>("file-encoding-menu");
    const btnValidateDestinationDialogQuotes = mustGetEl<HTMLButtonElement>("validate-destination-dialog-quotes");
    const btnSourcePreview = mustGetEl<HTMLButtonElement>("source-preview");
    const btnDeTofu = mustGetEl<HTMLButtonElement>("detofu");
    const btnClearSource = mustGetEl<HTMLButtonElement>("clear-source");
    const btnClearDestination = mustGetEl<HTMLButtonElement>("clear-destination");

    // Batch buttons
    const btnAdd = document.getElementById("batch-add") as HTMLButtonElement | null;
    const btnRemove = document.getElementById("batch-remove") as HTMLButtonElement | null;
    const btnBatchClear = document.getElementById("batch-clear") as HTMLButtonElement | null;
    const btnBatchBrowse = document.getElementById("batch-browse") as HTMLButtonElement | null;
    const btnBatchRun = document.getElementById("batch-run") as HTMLButtonElement | null;
    const btnOpenOut = document.getElementById("batch-open-outdir") as HTMLButtonElement | null;
    const btnBatchLogClear = document.getElementById("batch-log-clear") as HTMLButtonElement | null;

    // Batch refs
    const batchList = document.getElementById("batch-files") as HTMLSelectElement | null;
    const batchCount = document.getElementById("batch-count") as HTMLElement | null;
    const batchOutDir = document.getElementById("batch-outdir") as HTMLInputElement | null;
    const batchLog = document.getElementById("batch-log") as HTMLTextAreaElement | null;

    // Tabs
    const tabs = document.querySelectorAll(".tab");
    const panels = document.querySelectorAll(".tab-panel");

    // =========================================================
    // EDITORS
    // =========================================================

    let editorLeft!: EditorView;
    let editorRight!: EditorView;

    let currentOpenFilename = "";

    function isMarkdownFile(path: string): boolean {
        return /\.(md|markdown)$/i.test(path);
    }

    const compare = createCompareFeature({
        getSourceText: () =>
            hasSelection(editorLeft) ? getSelectedText(editorLeft) : getEditorText(editorLeft),
        getDestText: () => getEditorText(editorRight),
        isEnabled: () => cbCompare.checked,
        dispatchToDest: (spec) => preview.dispatchToDestination(spec),
    });

    const preview = createMarkdownPreviewFeature({
        button: btnSourcePreview,
        previewHost: sourcePreviewHost,
        editorHost: editorRightHost,

        getSourceDocument: () => editorLeft.state.doc,
        getDestinationEditor: () => editorRight,

        isMarkdown: () => isMarkdownFile(currentOpenFilename),
        preserveLineBreaks: getAppSettings().preserveMarkdownLineBreaks,

        getLabels: () => {
            const {buttons} = getLocale();

            return {
                open: buttons.sourcePreviewTitle,
                close: buttons.sourcePreviewCloseTitle,
                refresh: buttons.sourcePreviewRefreshTitle,
            };
        },

        onOpenLink: (url) => openUrl(url),
    });

    function createEditors() {
        editorLeft = new EditorView({
            state: EditorState.create({
                doc: "",
                extensions: [
                    basicSetup,
                    EditorView.lineWrapping,
                    EditorView.updateListener.of((update) => {
                        if (!update.docChanged) return;
                        setCharCountFast(update.state.doc.length);
                        preview.markDirty();
                    }),
                ],
            }),
            parent: editorLeftHost,
        });

        editorRight = new EditorView({
            state: EditorState.create({
                doc: "",
                extensions: [
                    EditorView.lineWrapping,
                    destinationMode.of([
                        basicSetup,
                        EditorState.readOnly.of(true),
                        EditorView.editable.of(false),
                        EditorView.contentAttributes.of({tabindex: "-1"}),
                        compare.compareField,
                    ]),
                ],
            }),
            parent: editorRightHost,
        });
    }

    // Editor Font
    const cbEditorFont = document.getElementById("cbEditorFont") as HTMLSelectElement;
    const spnEditorFontSize = document.getElementById("spnEditorFontSize") as HTMLInputElement;

    initEditorFontControls(cbEditorFont, spnEditorFontSize);

    // =========================================================
    // SMALL HELPERS
    // =========================================================

    function setStatus(text: string) {
        lblStatusBar.textContent = text;
    }

    function setCharCountFast(charCount: number) {
        lblCharCount.textContent = formatCharCount(charCount);
    }

    function appendLog(line: string) {
        if (!batchLog) return;

        if (batchLog.value.length > 0) {
            batchLog.value += "\n";
        }

        batchLog.value += line;
        batchLog.scrollTop = batchLog.scrollHeight;
    }

    function appendEditorLog(line: string) {
        if (!isEditorLogEnabled()) return;
        appendLog(line);
    }

    function getCurrentConfig(): ZhoConfig {
        return getCurrentConfigFromUi({
            rbManual,
            selectConfig,
            rbT2s,
            rbStd,
            rbZhHk,
            rbZhTw,
            cbRegionalTerms,
        });
    }

    function getInputText(): string {
        return hasSelection(editorLeft) ? getSelectedText(editorLeft) : getEditorText(editorLeft);
    }

    function getOutputText(): string {
        return hasSelection(editorRight) ? getSelectedText(editorRight) : getEditorText(editorRight);
    }

    function updateInputInfo(textCode: TextCode) {
        if (textCode === 1) {
            rbT2s.checked = true;
            lblInput.innerText = getRuntimeLabel("zhHant");
            lblInput.dataset.kind = "zhHant";
        } else if (textCode === 2) {
            rbS2t.checked = true;
            lblInput.innerText = getRuntimeLabel("zhHans");
            lblInput.dataset.kind = "zhHans";
        } else {
            lblInput.innerText = getRuntimeLabel("others");
            lblInput.dataset.kind = "others";
        }

        setCharCountFast(editorLeft.state.doc.length);
    }

    function updateOutputInfo(config: ZhoConfig) {
        if (lblInput.dataset.kind === "others") {
            lblOutput.innerText = getRuntimeLabel("others");
            lblOutput.dataset.kind = "others";
        } else if (config.endsWith("seal")) {
            lblOutput.innerText = getRuntimeLabel("seal");
            lblOutput.dataset.kind = "seal";
        } else if (config.includes("jp")) {
            lblOutput.innerText = getRuntimeLabel("japanese");
            lblOutput.dataset.kind = "japanese";
        } else if (config.startsWith("s") || !config.includes("s")) {
            lblOutput.innerText = getRuntimeLabel("zhHant");
            lblOutput.dataset.kind = "zhHant";
        } else {
            lblOutput.innerText = getRuntimeLabel("zhHans");
            lblOutput.dataset.kind = "zhHans";
        }
    }

    async function detectInputText(text: string) {
        const preview = text.trim().slice(0, 200);
        const textCode = await invoke<TextCode>("zho_check", {text: preview});
        updateInputInfo(textCode);
    }

    function updateBatchCount() {
        if (batchList && batchCount) {
            batchCount.textContent = String(batchList.options.length);
        }
    }

    function getSortedUniquePaths(existingPaths: string[], incomingPaths: string[]): string[] {
        const set = new Set(existingPaths);

        for (const path of incomingPaths) {
            if (!path) continue;
            set.add(path);
        }

        return Array.from(set).sort((a, b) =>
            a.localeCompare(b, undefined, {numeric: true, sensitivity: "base"}),
        );
    }

    function rebuildBatchList(paths: string[]) {
        if (!batchList) return;

        batchList.innerHTML = "";

        for (const path of paths) {
            const option = document.createElement("option");
            option.value = path;
            option.textContent = path;
            batchList.appendChild(option);
        }

        updateBatchCount();
    }

    // Use browser layout for font fallback, glyph rounding and letter spacing.
    const fileMeasure = document.createElement("span");
    fileMeasure.style.cssText = "position: fixed; visibility: hidden; white-space: nowrap; width: max-content; left: 0; top: 0";
    document.body.append(fileMeasure);
    let filename = "";
    let fileButtonInset = 0;
    let fullWidth = 0;

    function measureFilename(text: string): number {
        fileMeasure.textContent = text;
        return fileMeasure.getBoundingClientRect().width;
    }

    function fitFilename(width: number): string {
        const fits = (text: string) => measureFilename(text) <= width;
        if (fullWidth <= width) return filename;
        if (!fits("…")) return "";

        const chars = Array.from(filename);
        const dot = chars.lastIndexOf(".");
        const extension = dot > 0 ? chars.length - dot : 0;
        // Reserve the extension and a leading character, then grow both ends.
        let head = 1;
        let tail = Math.max(1, extension);
        const label = (left: number, right: number) =>
            chars.slice(0, left).join("") + "…" + chars.slice(-right).join("");
        while (tail > 1 && !fits(label(head, tail))) tail--;
        if (!fits(label(head, tail))) return fits(chars[0] + "…") ? chars[0] + "…" : "…";

        while (head + tail < chars.length - 1) {
            const moreHead = fits(label(head + 1, tail));
            const moreTail = fits(label(head, tail + 1));
            if (moreHead && (head <= tail || !moreTail)) head++;
            else if (moreTail) tail++;
            else break;
        }
        return label(head, tail);
    }

    function updateFileLabel() {
        if (btnCurrentFile.hidden) return;
        const width = btnCurrentFile.getBoundingClientRect().width - fileButtonInset;
        const label = fitFilename(width);
        if (btnCurrentFile.textContent !== label) btnCurrentFile.textContent = label;
    }

    new ResizeObserver(updateFileLabel).observe(btnCurrentFile);

    function setCurrentOpenFile(path: string) {
        if (isMarkdownFile(currentOpenFilename) !== isMarkdownFile(path)) {
            preview.markDirty();
        }

        if (!path || isOpenXmlOrPdf(path)) {
            currentOpenFilename = "";
            filename = "";
            btnCurrentFile.style.removeProperty("width");
            btnCurrentFile.textContent = "";
            btnCurrentFile.title = "";
            btnCurrentFile.hidden = true;
            fileEncodingMenu.hidden = true;
            return;
        }

        currentOpenFilename = path;
        filename = path.split(/[\\/]/).pop() ?? path;
        btnCurrentFile.title = path;
        btnCurrentFile.hidden = false;

        const style = getComputedStyle(btnCurrentFile);
        fileMeasure.style.font = style.font;
        fileMeasure.style.letterSpacing = style.letterSpacing;
        fullWidth = measureFilename(filename);
        fileButtonInset = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
            + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
        // Keep the flex basis independent of the abbreviated label.
        btnCurrentFile.style.width = `${Math.ceil(fullWidth + fileButtonInset)}px`;
        updateFileLabel();
    }

    function isOpenXmlOrPdf(path: string): boolean {
        const ext = path.split(".").pop()?.toLowerCase();

        return ext === "pdf"
            || ext === "docx"
            || ext === "xlsx"
            || ext === "pptx"
            || ext === "odt"
            || ext === "ods"
            || ext === "odp"
            || ext === "epub";
    }

    async function reloadCurrentFile(encoding: string) {
        if (!currentOpenFilename) return;

        const runtimes = getLocale().runtime;

        try {
            setStatus(format(runtimes.reloadingEncoding, {encoding}));

            const text = await invoke<string>("reload_text_file", {
                path: currentOpenFilename,
                encoding,
            });

            compare.clear();
            setEditorText(editorLeft, text);
            await detectInputText(text);

            setStatus(
                encoding === "auto"
                    ? runtimes.reloadedAutoEncoding
                    : format(runtimes.reloadedEncoding, {encoding}),
            );
        } catch (error) {
            const msg =
                typeof error === "string"
                    ? error
                    : (error as { message?: string })?.message ?? String(error);

            setStatus(format(runtimes.reloadFailed, {error: msg}));
        }
    }

    // =========================================================
    // MAIN ACTIONS
    // =========================================================

    async function handlePaste() {
        const pasted = await invoke<string | null>("paste_text2");

        const runtimes = getLocale().runtime;

        if (!pasted) {
            setStatus(runtimes.clipboardEmpty);
            return;
        }

        setCurrentOpenFile("");

        setEditorText(editorLeft, pasted, true); // paste: cursor at end

        await detectInputText(pasted);
        updateCharCount(editorLeft, lblCharCount);
        setStatus(runtimes.clipboardPasted);
    }

    async function handleCopy() {
        preview.close();
        const text = getEditorText(editorRight);
        const runtimes = getLocale().runtime;

        if (!text) {
            console.warn("No text to copy");
            setStatus(runtimes.noTextCopied);
            return;
        }

        try {
            await invoke<void>("copy_text2", {text});
            setStatus(runtimes.outputCopied);
        } catch (error) {
            console.error("Error copying text:", error);
            setStatus(format(runtimes.errorCopyText, {error: String(error)}));
        }
    }

    async function handleOpenFile() {
        await startOpenFileListener();

        const appSettings = getAppSettings();
        const customHeadingRegex = getCustomHeadingRegex();
        const runtimes = getLocale().runtime;

        try {
            const [filePath, fileContents] = await invoke<[string, string]>("open_file", {
                isReflow: appSettings.autoReflow,
                pageHeader: appSettings.addPageHeader,
                compact: appSettings.compactPdf,
                config: getCurrentConfig(),
                punctuation: cbPunctuation.checked,
                customHeadingRegex: customHeadingRegex,
                ignoreUntrustedPdfText: appSettings.ignoreUntrustedPdfText,
            });

            if (!filePath) {
                setStatus(runtimes.noFileSelected);
                return;
            }

            setCurrentOpenFile(filePath);

            const text = fileContents ?? "";
            setEditorText(editorLeft, text);
            await detectInputText(text);

            setStatus(format(runtimes.fileOpened, {filePath}));
        } catch (error) {
            appendLog(`✖ [OPEN] invoke open_file failed: ${String(error)}`);
            setStatus(format(runtimes.openFailed, {error: String(error)}));
        } finally {
            stopOpenFileListener();
        }
    }

    async function handleSaveFile() {
        const runtimes = getLocale().runtime;

        try {
            const appSettings = getAppSettings();
            const saveSource = appSettings.saveTarget === "source";
            if (!saveSource) preview.close();
            const content = getEditorText(saveSource ? editorLeft : editorRight);

            const target =
                appSettings.saveTarget.charAt(0).toUpperCase() +
                appSettings.saveTarget.slice(1);
            setStatus(format(runtimes.selectSavePath, {target}));

            const result = await invoke<string>("save_file", {content});
            setStatus(format(runtimes.fileSaved, {filePath: result}));
        } catch (error) {
            console.error("Error saving file:", error);
            setStatus(
                format(runtimes.fileNotSaved, {error: String(error)})
            );
        }
    }

    async function handleConvert() {
        preview.close();
        const runtimes = getLocale().runtime;

        try {
            btnConvert.disabled = true;
            setStatus(runtimes.converting);

            const config = getCurrentConfig();
            const punctuation = cbPunctuation.checked;
            const text = getInputText();

            const result = await invoke<string>("convert_text", {
                text,
                config,
                punctuation,
            });

            // The user can reopen the preview while the conversion is running.
            preview.close();
            compare.clear();
            setEditorText(editorRight, result);
            if (cbCompare.checked) {
                compare.apply();
            }
            updateOutputInfo(config);

            setStatus(
                hasSelection(editorLeft)
                    ? format(runtimes.selectionConverted, {config})
                    : format(runtimes.conversionComplete, {config}),
            );
        } catch (error) {
            const msg =
                typeof error === "string"
                    ? error
                    : (error as { message?: string })?.message ?? String(error);

            setStatus(format(runtimes.convertFailed, {error: msg}));
        } finally {
            btnConvert.disabled = false;
        }
    }

    async function handleReflow() {
        preview.close();
        const runtimes = getLocale().runtime;

        try {
            setStatus(runtimes.reflowing);

            const text = getInputText();

            if (!text) {
                setStatus(runtimes.noReflowText);
                return;
            }
            const appSettings = getAppSettings();
            const pageHeader = appSettings.addPageHeader;
            const compact = appSettings.compactPdf;
            const customHeadingRegex = getCustomHeadingRegex();

            const result = await invoke<string>("reflow_text", {
                text,
                pageHeader,
                compact,
                customHeadingRegex,
            });

            preview.close();
            compare.clear();
            setEditorText(editorRight, result);
            lblOutput.innerText = lblInput.innerText;

            setStatus(
                hasSelection(editorLeft)
                    ? runtimes.selectionReflowComplete
                    : runtimes.reflowComplete,
            );
        } catch (error) {
            const msg =
                typeof error === "string"
                    ? error
                    : (error as any)?.message ?? String(error);

            setStatus(format(runtimes.reflowFailed, {error: msg}));
        }
    }

    async function handleNormCompat() {
        const runtimes = getLocale().runtime;

        try {
            setStatus(runtimes.normalizingCompat);

            const text = getInputText();

            if (!text) {
                setStatus(runtimes.noCompatText);
                return;
            }

            const extended = getAppSettings().extendUnicodeCompat;

            const result = await invoke<string>("normalize_compat", {
                text,
                extended,
            });

            if (text === result) {
                setStatus(runtimes.noCompatFound);
                return;
            }

            compare.clear();
            setEditorText(editorLeft, result);

            setStatus(
                hasSelection(editorLeft)
                    ? runtimes.selectionNormalizationComplete
                    : runtimes.normalizationComplete,
            );
        } catch (error) {
            const msg =
                typeof error === "string"
                    ? error
                    : (error as any)?.message ?? String(error);

            setStatus(format(runtimes.normalizationFailed, {error: msg}));
        }
    }

    async function handleNormDialogQuotes() {
        preview.close();
        const runtimes = getLocale().runtime;

        try {
            setStatus(runtimes.normalizingDialogQuotes);

            const text = getInputText();

            if (!text) {
                setStatus(runtimes.noSourceText);
                return;
            }

            const result = await invoke<string>("normalize_dialog_quotes", {
                text,
            });

            preview.close();
            compare.clear();
            setEditorText(editorRight, result);

            setStatus(
                hasSelection(editorLeft)
                    ? runtimes.selectionNormalizationDialogQuotesComplete
                    : runtimes.normalizationDialogQuotesComplete,
            );
        } catch (error) {
            const msg =
                typeof error === "string"
                    ? error
                    : (error as any)?.message ?? String(error);

            setStatus(format(runtimes.normalizationFailed, {error: msg}));
        }
    }

    async function handleValidateDialogQuotes(
        getText: () => string,
        editor: EditorView
    ): Promise<void> {
        const runtimes = getLocale().runtime;

        try {
            setStatus(runtimes.validatingDialogQuotes);

            const text = getText();

            if (!text) {
                setStatus(runtimes.noSourceText);
                return;
            }

            const result = await invoke<DialogQuoteValidationResult>(
                "validate_dialog_quotes",
                {text}
            );

            const firstValidatedLine = hasSelection(editor)
                ? editor.state.doc.lineAt(editor.state.selection.main.from).number
                : 1;

            const displayedResult = firstValidatedLine === 1
                ? result
                : {
                    ...result,
                    suspicious_lines: result.suspicious_lines.map((issue) => ({
                        ...issue,
                        line_number: issue.line_number + firstValidatedLine - 1,
                    })),
                };

            showQuoteValidationDialog(displayedResult, (lineNumber) =>
                goToLine(editor, lineNumber)
            );

            setStatus(runtimes.validationCompleted);
        } catch (error: unknown) {
            const msg =
                error instanceof Error
                    ? error.message
                    : typeof error === "string"
                        ? error
                        : String(error);

            setStatus(format(runtimes.validationFailed, {error: msg}));
        }
    }

    function goToLine(editor: EditorView, lineNumber: number): void {
        const doc = editor.state.doc;

        const line = doc.line(
            Math.max(1, Math.min(lineNumber, doc.lines))
        );

        editor.dispatch({
            selection: {
                anchor: line.from,
            },
            effects: EditorView.scrollIntoView(line.from, {
                y: "center",
            }),
        });

        editor.focus();
    }

    async function handleDeTofu() {
        preview.close();
        const runtimes = getLocale().runtime;

        try {
            setStatus(runtimes.runningDeTofu);

            const before = getEditorText(editorRight);

            if (!before) {
                setStatus(runtimes.noSourceText);
                return;
            }

            const appSettings = getAppSettings();

            const after = await invoke<string>("detofu", {
                text: before,
                level: appSettings.deTofuLevel,
            });

            preview.close();
            compare.clear();

            if (after === before) {
                setStatus(runtimes.noDeTofuNeeded);
                return;
            }

            setEditorText(editorRight, after);

            compare.applyTexts(before, after, (original, replacement) =>
                `DeTofu: ${original} → ${replacement}`,
            );

            setStatus(runtimes.deTofuComplete);
        } catch (error) {
            const msg =
                typeof error === "string"
                    ? error
                    : (error as any)?.message ?? String(error);

            setStatus(format(runtimes.deTofuFailed, {error: msg}));
        }
    }

    function handleClearSource() {
        if (!clearEditor(editorLeft)) return;

        setCurrentOpenFile("");

        updateCharCount(editorLeft, lblCharCount);
        focusInput(editorLeft);
        lblInput.innerText = "";
        setStatus(getLocale().runtime.sourceCleared);
    }

    function handleClearDestination() {
        preview.close();
        compare.clear();
        if (!clearEditor(editorRight)) return;
        lblOutput.innerText = "";
        setStatus(getLocale().runtime.destinationCleared);
    }

    // =========================================================
    // BATCH ACTIONS
    // =========================================================

    async function handleBatchAdd() {
        if (!batchList) return;

        const paths = await invoke<string[]>("pick_paths_batch");
        addPathsToBatchList(paths);
    }

    function handleBatchRemove() {
        if (!batchList) return;

        Array.from(batchList.selectedOptions).forEach((option) => option.remove());
        updateBatchCount();
    }

    function handleBatchClear() {
        if (!batchList) return;

        batchList.innerHTML = "";
        updateBatchCount();
    }

    async function handleBatchBrowse() {
        const dir = await invoke<string>("pick_output_dir");
        if (dir && batchOutDir) {
            batchOutDir.value = dir;
        }
    }

    async function handleBatchRun() {
        if (!batchList) return;

        const paths = Array.from(batchList.options)
            .map((o) => o.value)
            .filter(Boolean);

        const runtimes = getLocale().runtime;

        if (paths.length === 0) {
            setStatus(runtimes.noFilesSelected);
            return;
        }

        const outputDir = (batchOutDir?.value ?? "").trim();
        if (!outputDir) {
            setStatus(runtimes.outputDirectoryNotSet);
            return;
        }

        const config = getCurrentConfig();
        const punctuation = cbPunctuation.checked;
        const appSettings = getAppSettings();
        const convertFilename = appSettings.convertFilename;
        const overwriteOutput = appSettings.overwriteOutput;
        const customHeadingRegex = getCustomHeadingRegex();
        const isReflow = appSettings.autoReflow;
        const autoDetectCjkEncoding = appSettings.autoDetectCjkEncoding;

        if (batchLog) {
            batchLog.value = "";
        }

        const logs = getLocale().batchLogs;

        appendLog(`== ${logs.globalInfo} ==`);
        appendLog(`${logs.files}: ${paths.length}`);
        appendLog(`${logs.output}: ${outputDir}`);
        appendLog(`${logs.config}: ${config}`);
        appendLog(`${logs.punctuation}: ${punctuation}`);
        appendLog(`${logs.convertFilename}: ${convertFilename}`);
        appendLog(`${logs.reflowPdf}: ${isReflow}`);
        appendLog(`${logs.autoDetectCjkEncoding}: ${autoDetectCjkEncoding}`);
        appendLog("-----------------------------");

        try {
            await startBatchListener();
            setStatus(runtimes.batchRunning);

            await invoke<void>("run_batch_convert", {
                paths,
                outputDir,
                config,
                punctuation,
                convertFilename,
                overwriteOutput,
                customHeadingRegex,
                isReflow,
                autoDetectCjkEncoding,
            });

            const hadError = getBatchHadError();
            appendLog(
                hadError
                    ? `⚠ ${logs.completedWithErrors}`
                    : `✔ ${logs.completedSuccessfully}`
            );
            setStatus(hadError ? format(runtimes.batchWithError, {config}) : format(runtimes.batchCompleted, {config}));
        } catch (error: unknown) {
            const msg =
                typeof error === "string"
                    ? error
                    : (error as { message?: string })?.message ?? JSON.stringify(error);

            appendLog(`✖ ${logs.failed}:`);
            appendLog(msg);
            setStatus(runtimes.batchFailed);
        } finally {
            stopBatchListener();
        }
    }

    async function handleOpenOutputDir() {
        const outputDir = (batchOutDir?.value ?? "").trim();
        const runtimes = getLocale().runtime;

        if (!outputDir) {
            setStatus(runtimes.noOutputFolderSelected);
            return;
        }

        try {
            await invoke<void>("open_output_dir", {outputDir});
            setStatus(format(runtimes.outputFolderOpened, {path: outputDir}));
        } catch (error) {
            console.error("open_output_dir failed:", error);
            setStatus(format(runtimes.outputFolderError, {error: String(error)}));
        }
    }

    function handleBatchLogClear() {
        if (!batchLog) return;

        batchLog.value = "";
        setStatus(getLocale().runtime.logCleared);
    }

    function addPathsToBatchList(paths: string[]) {
        if (!batchList) return;

        const existing = Array.from(batchList.options).map((o) => o.value);
        const before = existing.length;
        const sorted = getSortedUniquePaths(existing, paths);

        rebuildBatchList(sorted);

        const added = sorted.length - before;
        if (added > 0) {
            setStatus(format(getLocale().runtime.addedFiles, {count: added}));
        }
    }

    // =========================================================
    // DRAG / DROP
    // =========================================================

    async function openFirstPathToEditor(path: string) {
        const runtimes = getLocale().runtime;

        try {
            await startOpenFileListener();
            setStatus(runtimes.opening);

            const appSettings = getAppSettings();

            const [pathStr, text] = await invoke<[string, string]>("open_path_to_editor", {
                path,
                isReflow: appSettings.autoReflow,
                pageHeader: appSettings.addPageHeader,
                compact: appSettings.compactPdf,
                config: getCurrentConfig(),
                punctuation: cbPunctuation.checked,
                customHeadingRegex: appSettings.customHeadingRegex,
                ignoreUntrustedPdfText: appSettings.ignoreUntrustedPdfText,
            });

            setCurrentOpenFile(pathStr);

            setEditorText(editorLeft, text);
            await detectInputText(text);

            setStatus(format(runtimes.fileDropped, {filePath: pathStr}));
        } catch (error: unknown) {
            const msg =
                typeof error === "string"
                    ? error
                    : (error as { message?: string })?.message ?? JSON.stringify(error);

            setStatus(format(runtimes.dropFailed, {error: msg}));
            appendEditorLog("✖ Drop failed:");
            appendEditorLog(msg);
        } finally {
            stopOpenFileListener();
        }
    }

    async function setupDragDrop() {
        await setupUnifiedDrop({
            editorHost: editorLeftHost,
            batchList,
            onOpenEditor: openFirstPathToEditor,
            onAddBatch: addPathsToBatchList,
        });
    }

    // =========================================================
    // UI WIRING
    // =========================================================

    function setupTabBehavior() {
        tabs.forEach((tab) => {
            tab.addEventListener("click", () => {
                tabs.forEach((t) => {
                    t.classList.remove("active");
                    t.setAttribute("aria-selected", "false");
                });

                panels.forEach((panel) => panel.classList.remove("active"));

                tab.classList.add("active");
                tab.setAttribute("aria-selected", "true");

                const panelId = tab.getAttribute("aria-controls");
                if (panelId) {
                    document.getElementById(panelId)?.classList.add("active");
                }
            });
        });
    }

    function setupConfigBehavior() {
        function updateRegionalTermsState() {
            const enabled = !rbStd.checked;

            cbRegionalTerms.disabled = !enabled;

            // if (!enabled) {
            //     cbRegionalTerms.checked = false;
            // }
        }

        cbRegionalTerms.addEventListener("change", updateRegionalTermsState);

        rbStd.addEventListener("change", updateRegionalTermsState);
        rbZhTw.addEventListener("change", updateRegionalTermsState);
        rbZhHk.addEventListener("change", updateRegionalTermsState);

        selectConfig.addEventListener("click", () => {
            rbManual.checked = true;
        });

        updateRegionalTermsState();
    }

    function setupMainButtons() {
        btnPaste.addEventListener("click", handlePaste);
        btnCopy.addEventListener("click", handleCopy);
        btnOpenFile.addEventListener("click", handleOpenFile);
        btnSaveFile.addEventListener("click", handleSaveFile);
        btnConvert.addEventListener("click", handleConvert);
        btnReflow.addEventListener("click", handleReflow);   // ⭐ NEW
        btnNormCompat.addEventListener("click", handleNormCompat);   // ⭐ NEW
        btnNormDialogQuotes.addEventListener("click", handleNormDialogQuotes);   // ⭐ NEW
        btnValidateSourceDialogQuotes.addEventListener("click", () =>
            handleValidateDialogQuotes(getInputText, editorLeft)
        );

        btnValidateDestinationDialogQuotes.addEventListener("click", () => {
            preview.close();
            return handleValidateDialogQuotes(getOutputText, editorRight);
        });
        btnSourcePreview.addEventListener("click", preview.toggle);
        mustGetEl<HTMLInputElement>("cbPreserveMarkdownLineBreaks").addEventListener("change", () => {
            preview.setPreserveLineBreaks(getAppSettings().preserveMarkdownLineBreaks);
        });
        btnDeTofu.addEventListener("click", handleDeTofu);   // ⭐ NEW
        btnClearSource.addEventListener("click", handleClearSource);
        btnClearDestination.addEventListener("click", handleClearDestination);
        cbCompare.addEventListener("change", () => {
            preview.close();
            compare.clear();

            const runtimes = getLocale().runtime;

            if (cbCompare.checked) {
                setStatus(runtimes.comparing);
                compare.apply();
                setStatus(runtimes.compareCompleted);
            } else {
                setStatus(runtimes.compareDisabled);
            }
        });

        btnCurrentFile.addEventListener("click", (event) => {
            event.stopPropagation();

            if (!currentOpenFilename) return;

            fileEncodingMenu.hidden = !fileEncodingMenu.hidden;
        });

        fileEncodingMenu.addEventListener("click", async (event) => {
            const button =
                (event.target as HTMLElement).closest<HTMLButtonElement>(
                    "button[data-encoding]",
                );

            if (!button) return;

            const encoding = button.dataset.encoding;
            if (!encoding) return;

            fileEncodingMenu.hidden = true;

            await reloadCurrentFile(encoding);
        });

        document.addEventListener("click", () => {
            fileEncodingMenu.hidden = true;
        });

        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                fileEncodingMenu.hidden = true;
                preview.close();
            }
        });
    }

    function setupBatchButtons() {
        btnAdd?.addEventListener("click", handleBatchAdd);
        btnRemove?.addEventListener("click", handleBatchRemove);
        btnBatchClear?.addEventListener("click", handleBatchClear);
        btnBatchBrowse?.addEventListener("click", handleBatchBrowse);
        btnBatchRun?.addEventListener("click", handleBatchRun);
        btnOpenOut?.addEventListener("click", handleOpenOutputDir);
        btnBatchLogClear?.addEventListener("click", handleBatchLogClear);
    }

    function setupTauriListeners() {
        setupListeners({
            setStatusBar: setStatus,
            appendLog,
            appendEditorLog,
        });
    }

    // =========================================================
    // PUBLIC APP API
    // =========================================================

    function init() {
        createEditors();
        setupTauriListeners();
        setupTabBehavior();
        setupConfigBehavior();
        setupMainButtons();
        setupBatchButtons();

        setCharCountFast(editorLeft.state.doc.length);

        setupDragDrop().catch((error) => {
            console.error("setupUnifiedDrop failed:", error);
        });
    }

    return {init};
}
