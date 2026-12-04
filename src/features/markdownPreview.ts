// src/features/markdownPreview.ts
// On-demand source preview in the destination pane.

import {Compartment, EditorState, type Text, type TransactionSpec} from "@codemirror/state";
import {EditorView} from "@codemirror/view";
import {minimalSetup} from "codemirror";
import MarkdownIt from "markdown-it";
import bookOpenSvg from "../assets/icons/book_open.svg?raw";
import arrowSyncSvg from "../assets/icons/sync_circle.svg?raw";

/** Public lifecycle API for the source preview. */
export type MarkdownPreviewFeature = {
    /** Open a preview, refresh a stale preview, or close a current preview. */
    toggle: () => void;
    /** Close the preview regardless of its freshness. */
    close: () => void;
    /** Mark a visible preview stale without reading or rendering the source. */
    markDirty: () => void;
    /** Update Markdown soft-break rendering and invalidate its visible snapshot. */
    setPreserveLineBreaks: (preserveLineBreaks: boolean) => void;
    /** Return whether the preview is visible, including when stale. */
    isActive: () => boolean;
    /** Apply destination effects even while the view is showing the source. */
    dispatchToDestination: (spec: TransactionSpec) => void;
};

/** Holds the destination extensions that are replaced in the reading state. */
export const destinationMode = new Compartment();

const readingMode = [
    minimalSetup,
    EditorState.readOnly.of(true),
    EditorState.changeFilter.of(() => false),
    EditorView.editable.of(false),
    EditorView.contentAttributes.of({tabindex: "0", "aria-readonly": "true"}),
    EditorView.editorAttributes.of({class: "cm-reading-mode"}),
];

/** Off = editor visible; active = current preview; dirty = stale preview. */
type PreviewState = "off" | "active" | "dirty";

/** Localized action labels, resolved at the time they are needed. */
export type MarkdownPreviewLabels = {
    open: string;
    close: string;
    refresh: string;
};

/** Host elements and callbacks supplied by the application. */
export type MarkdownPreviewOptions = {
    button: HTMLButtonElement;
    previewHost: HTMLElement;
    editorHost: HTMLElement;
    getDestinationEditor: () => EditorView;
    /** Return the immutable source snapshot, including text outside the viewport. */
    getSourceDocument: () => Text;
    getLabels: () => MarkdownPreviewLabels;
    preserveLineBreaks: boolean;
    /** Optional format selector; defaults to Markdown when omitted. */
    isMarkdown?: () => boolean;
    /** Optional handler for explicitly clicked HTTP(S) or mailto links. */
    onOpenLink?: (url: string) => void | Promise<void>;
};

/**
 * Create an independent, manually refreshed source preview.
 *
 * Markdown hides the destination view. Plain text reuses it with a temporary
 * state, so the destination document, selection, history and compare state
 * remain available for restoration.
 *
 * State transitions:
 * - off -> active: render and show the source.
 * - active -> dirty: source changes; keep the existing rendered snapshot.
 * - dirty -> active: explicitly refresh the snapshot.
 * - active/dirty -> off: close and restore the destination editor.
 *
 * Wire toggle() to the toolbar button and markDirty() to the source editor's
 * document-change listener. The caller owns keyboard and action integration.
 *
 * @param opts Host elements, source provider and application callbacks.
 * @returns The preview lifecycle API.
 */
export function createMarkdownPreviewFeature(opts: MarkdownPreviewOptions): MarkdownPreviewFeature {
    const {button, previewHost, editorHost} = opts;
    let state: PreviewState = "off";
    let destinationState: EditorState | undefined;
    let destinationScroll: ReturnType<EditorView["scrollSnapshot"]> | undefined;

    const markdown = new MarkdownIt({
        html: false,
        linkify: false,
        typographer: false,
        breaks: opts.preserveLineBreaks,
    });

    // Render image descriptions as text, avoiding automatic network requests
    // and local resource loading from untrusted source documents.
    markdown.renderer.rules.image = (tokens, idx) =>
        markdown.utils.escapeHtml(tokens[idx].content);

    // Keep link navigation under application control. Only explicitly clicked
    // links with an allowed scheme are forwarded to the optional callback.
    previewHost.addEventListener("click", (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const link = target.closest<HTMLAnchorElement>("a[href]");
        if (!link || !previewHost.contains(link)) return;
        event.preventDefault();
        const href = link.getAttribute("href") ?? "";
        if (!opts.onOpenLink || !/^(https?:\/\/|mailto:)/i.test(href)) return;
        void Promise.resolve().then(() => opts.onOpenLink?.(href)).catch((error) => {
            console.error("Failed to open preview link:", error);
        });
    });
    // Prevent middle-click from opening links inside the application WebView.
    previewHost.addEventListener("auxclick", (event) => {
        if (event.target instanceof Element && event.target.closest("a[href]")) {
            event.preventDefault();
        }
    });

    /** Resolve labels independently of state changes for runtime i18n. */
    function refreshLabels(): void {
        const labels = opts.getLabels();
        const label = state === "off" ? labels.open
            : state === "dirty" ? labels.refresh : labels.close;
        button.title = label;
        button.setAttribute("aria-label", label);
    }

    /** Synchronize toolbar appearance; never serialize the source here. */
    function updateButton(): void {
        button.dataset.state = state;
        // Only trusted, build-time SVG assets are inserted into the button.
        button.innerHTML = state === "dirty" ? arrowSyncSvg : bookOpenSvg;
        button.setAttribute("aria-controls", destinationState ? editorHost.id : previewHost.id);
        button.setAttribute("aria-expanded", String(state !== "off"));
        refreshLabels();
    }

    function restoreDestination(): void {
        if (!destinationState) return;
        const editor = opts.getDestinationEditor();
        editor.setState(destinationState);
        destinationState = undefined;
        if (destinationScroll) editor.dispatch({effects: destinationScroll});
    }

    /** Render only on explicit open or refresh, then commit the new state. */
    function render(): void {
        const editor = opts.getDestinationEditor();
        const source = opts.getSourceDocument();
        const isMarkdown = opts.isMarkdown?.() ?? true;
        if (state === "off") destinationScroll = editor.scrollSnapshot();

        if (isMarkdown) {
            restoreDestination();
            previewHost.innerHTML = markdown.render(source.toString());
            editorHost.hidden = true;
            previewHost.hidden = false;
        } else {
            previewHost.hidden = true;
            previewHost.replaceChildren();
            editorHost.hidden = false;
            // Reconfigure a fork of the destination state. CodeMirror can
            // insert the source's Text tree directly, without serializing it.
            destinationState ??= editor.state;
            editor.setState(destinationState.update({
                changes: {from: 0, to: destinationState.doc.length, insert: source},
                selection: {anchor: 0},
                effects: destinationMode.reconfigure(readingMode),
            }).state);
            editor.dispatch({effects: EditorView.scrollIntoView(0, {y: "start"})});
        }
        state = "active";
        updateButton();
    }

    /** Restore the destination and release the rendered snapshot. */
    function close(): void {
        if (state === "off") return;
        previewHost.hidden = true;
        previewHost.replaceChildren();
        editorHost.hidden = false;
        restoreDestination();
        destinationScroll = undefined;
        state = "off";
        updateButton();
        opts.getDestinationEditor().requestMeasure();
    }

    /** Dispatch the toolbar action according to the current state. */
    function toggle(): void {
        if (state === "active") close();
        else render();
    }

    /**
     * Invalidate once per rendered snapshot. Subsequent edits are no-ops.
     * No source serialization, Markdown parsing or preview DOM updates occur.
     */
    function markDirty(): void {
        if (state !== "active") return;
        state = "dirty";
        updateButton();
    }

    function setPreserveLineBreaks(preserveLineBreaks: boolean): void {
        if (markdown.options.breaks === preserveLineBreaks) return;
        markdown.set({breaks: preserveLineBreaks});
        if (!previewHost.hidden) markDirty();
    }

    /** A dirty preview is still visible and therefore considered active. */
    function isActive(): boolean {
        return state !== "off";
    }

    function dispatchToDestination(spec: TransactionSpec): void {
        if (!destinationState) {
            opts.getDestinationEditor().dispatch(spec);
            return;
        }
        const update = destinationState.update(spec);
        destinationState = update.state;
        destinationScroll = destinationScroll?.map(update.changes);
    }

    // Initialize the toolbar and host visibility without reading the source.
    previewHost.hidden = true;
    editorHost.hidden = false;
    updateButton();

    return {toggle, close, markDirty, setPreserveLineBreaks, isActive, dispatchToDestination};
}
