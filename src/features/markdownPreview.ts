// src/features/markdownPreview.ts
// On-demand source preview, independent of the destination CodeMirror document.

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
    /** Return whether the preview is visible, including when stale. */
    isActive: () => boolean;
};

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
    /** Return the entire source document, not just its selection. */
    getSourceText: () => string;
    getLabels: () => MarkdownPreviewLabels;
    /** Optional format selector; defaults to Markdown when omitted. */
    isMarkdown?: () => boolean;
    /** Optional handler for explicitly clicked HTTP(S) or mailto links. */
    onOpenLink?: (url: string) => void | Promise<void>;
    /** Called after restoring the editor, e.g. to request a CM measurement. */
    onClose?: () => void;
};

/**
 * Create an independent, manually refreshed source preview.
 *
 * The destination editor is hidden, never replaced or mutated. Its document,
 * selection, undo history and compare decorations remain intact.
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

    const markdown = new MarkdownIt({
        html: false,
        linkify: false,
        typographer: false,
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
        button.setAttribute("aria-controls", previewHost.id);
        button.setAttribute("aria-expanded", String(state !== "off"));
        refreshLabels();
    }

    /** Render only on explicit open or refresh, then commit the new state. */
    function render(): void {
        const text = opts.getSourceText();
        const isMarkdown = opts.isMarkdown?.() ?? true;
        if (isMarkdown) {
            previewHost.innerHTML = markdown.render(text);
        } else {
            previewHost.textContent = text;
        }
        previewHost.classList.toggle("plain-text-preview", !isMarkdown);
        editorHost.hidden = true;
        previewHost.hidden = false;
        state = "active";
        updateButton();
    }

    /** Restore the destination and release the rendered snapshot. */
    function close(): void {
        if (state === "off") return;
        previewHost.hidden = true;
        previewHost.replaceChildren();
        editorHost.hidden = false;
        state = "off";
        updateButton();
        opts.onClose?.();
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

    /** A dirty preview is still visible and therefore considered active. */
    function isActive(): boolean {
        return state !== "off";
    }

    // Initialize the toolbar and host visibility without reading the source.
    previewHost.hidden = true;
    editorHost.hidden = false;
    updateButton();

    return {toggle, close, markDirty, isActive};
}
