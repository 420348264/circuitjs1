/*
    Copyright (C) Paul Falstad and Iain Sharp

    This file is part of CircuitJS1.

    CircuitJS1 is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 2 of the License, or
    (at your option) any later version.

    CircuitJS1 is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, see <http://www.gnu.org/licenses/>.
*/

// Import a circuit from a schematic image (photo, screenshot or scan).
// The image is sent directly from the browser to the DeepSeek API,
// which returns the circuit in CircuitJS1 text format. No server is
// involved. The API key is stored in localStorage only, never in code.
//
// Port of pfalstad/circuitjs1 PR #300 ("Import from Schematic Image"),
// with the original Gemini call replaced by DeepSeek. The API call and
// pure helpers live in SchematicImageImport.ts; this file is the dialog
// UI only (follows the ImportFromTextDialog / ImportFromDropboxDialog
// pattern).

import { Dialog } from "./Dialog";
import { CirSim } from "./CirSim";
import { Locale } from "./Locale";
import {
    callDeepSeekApi,
    getApiKey,
    setApiKey,
    maskApiKey,
    MAX_FILE_SIZE,
    MAX_IMAGE_DIMENSION,
    JPEG_QUALITY
} from "./SchematicImageImport";

export class ImportFromSchematicDialog extends Dialog {
    sim: CirSim;
    imageDataUrl: string | null = null;
    fileInput: HTMLInputElement;

    statusLabel: HTMLDivElement;
    fileNameLabel: HTMLDivElement;
    imagePreview: HTMLDivElement;
    circuitTextArea: HTMLTextAreaElement;
    analyzeButton: HTMLButtonElement;
    importButton: HTMLButtonElement;
    apiKeyLabel: HTMLDivElement;

    constructor(csim: CirSim) {
        super();
        this.sim = csim;
        this.closeOnEnter = false;

        this.dialogEl.innerHTML = "";

        const title = document.createElement("div");
        title.textContent = Locale.LS("Import from Schematic Image");
        title.style.fontWeight = "bold";
        title.style.marginBottom = "8px";
        this.dialogEl.appendChild(title);

        const hint = document.createElement("div");
        hint.textContent = Locale.LS("Choose a photo, screenshot or scan of a schematic. It will be analyzed by the DeepSeek API and converted to a circuit.");
        hint.style.marginBottom = "8px";
        hint.style.maxWidth = "420px";
        this.dialogEl.appendChild(hint);

        // Image preview (also a drag-and-drop target)
        this.imagePreview = document.createElement("div");
        this.imagePreview.style.cssText = "width:400px;max-width:90vw;height:200px;border:1px solid #999;background:#f9f9f9;display:flex;align-items:center;justify-content:center;color:#999;overflow:hidden;";
        this.imagePreview.textContent = Locale.LS("No image selected");
        this.dialogEl.appendChild(this.imagePreview);

        // File chooser row
        const filePanel = document.createElement("div");
        filePanel.style.cssText = "display:flex;gap:8px;align-items:center;margin-top:8px;";
        const chooseImageButton = document.createElement("button");
        chooseImageButton.textContent = Locale.LS("Choose Image...");
        filePanel.appendChild(chooseImageButton);
        this.fileNameLabel = document.createElement("div");
        filePanel.appendChild(this.fileNameLabel);
        this.dialogEl.appendChild(filePanel);

        // Status label
        this.statusLabel = document.createElement("div");
        this.statusLabel.textContent = Locale.LS("Status: ") + Locale.LS("Ready");
        this.statusLabel.style.marginTop = "8px";
        this.dialogEl.appendChild(this.statusLabel);

        // Circuit text area (editable so the user can fix mistakes before importing)
        this.circuitTextArea = document.createElement("textarea");
        this.circuitTextArea.style.width = "400px";
        this.circuitTextArea.style.maxWidth = "90vw";
        this.circuitTextArea.style.height = "150px";
        this.circuitTextArea.style.display = "block";
        this.circuitTextArea.style.marginTop = "8px";
        this.dialogEl.appendChild(this.circuitTextArea);

        // Button row
        const hp = document.createElement("div");
        hp.style.cssText = "display:flex;gap:8px;margin-top:8px;";
        this.dialogEl.appendChild(hp);

        this.analyzeButton = document.createElement("button");
        this.analyzeButton.textContent = Locale.LS("Analyze");
        this.analyzeButton.disabled = true;
        hp.appendChild(this.analyzeButton);

        this.importButton = document.createElement("button");
        this.importButton.textContent = Locale.LS("Import Circuit");
        this.importButton.disabled = true;
        hp.appendChild(this.importButton);

        const cancelButton = document.createElement("button");
        cancelButton.textContent = Locale.LS("Cancel");
        cancelButton.style.marginLeft = "auto";
        hp.appendChild(cancelButton);

        // API key display row
        const keyPanel = document.createElement("div");
        keyPanel.style.cssText = "display:flex;gap:8px;align-items:center;margin-top:8px;";
        this.apiKeyLabel = document.createElement("div");
        this.updateApiKeyLabel();
        keyPanel.appendChild(this.apiKeyLabel);
        const changeKeyButton = document.createElement("button");
        changeKeyButton.textContent = Locale.LS("Change");
        keyPanel.appendChild(changeKeyButton);
        this.dialogEl.appendChild(keyPanel);

        // Hint: where to get a DeepSeek API key
        const keyHint = document.createElement("div");
        keyHint.style.cssText = "margin-top:4px;font-size:12px;color:#666;";
        keyHint.textContent = Locale.LS("Get your API key at DeepSeek Platform: ");
        const keyLink = document.createElement("a");
        keyLink.href = "https://platform.deepseek.com/api_keys";
        keyLink.target = "_blank";
        keyLink.rel = "noopener";
        keyLink.textContent = "platform.deepseek.com";
        keyHint.appendChild(keyLink);
        this.dialogEl.appendChild(keyHint);

        // Hidden file input
        this.fileInput = document.createElement("input");
        this.fileInput.type = "file";
        this.fileInput.accept = "image/*";
        this.fileInput.style.display = "none";
        document.body.appendChild(this.fileInput);
        this.fileInput.addEventListener("change", () => {
            if (this.fileInput.files && this.fileInput.files.length > 0)
                this.loadImageFile(this.fileInput.files[0]);
            this.fileInput.value = "";
        });

        // Drag and drop onto the preview area
        this.imagePreview.addEventListener("dragover", (e) => { e.preventDefault(); });
        this.imagePreview.addEventListener("drop", (e) => {
            e.preventDefault();
            const file = e.dataTransfer?.files?.[0];
            if (file)
                this.loadImageFile(file);
        });

        chooseImageButton.addEventListener("click", () => this.fileInput.click());

        this.analyzeButton.addEventListener("click", () => this.onAnalyze());
        this.importButton.addEventListener("click", () => this.onImport());
        cancelButton.addEventListener("click", () => this.closeDialog());
        changeKeyButton.addEventListener("click", () => {
            const newKey = window.prompt(Locale.LS("Enter your DeepSeek API key:"), getApiKey());
            if (newKey != null && newKey.trim() !== "") {
                setApiKey(newKey.trim());
                this.updateApiKeyLabel();
            }
        });

        this.show();
    }

    private updateApiKeyLabel(): void {
        const key = getApiKey();
        this.apiKeyLabel.textContent = Locale.LS("DeepSeek API Key: ") +
            (key ? maskApiKey(key) : Locale.LS("(not set)"));
    }

    // Translate an error thrown by callDeepSeekApi(). The static messages go
    // through Locale.LS(); the dynamic "API error (HTTP N)" one is matched
    // and rebuilt so the number survives translation.
    private localizeError(err: any): string {
        const msg = String(err?.message || "");
        const m = msg.match(/^API error \(HTTP (\d+)\)\. Try again\.$/);
        if (m)
            return Locale.LS("API error. Try again.") + " (HTTP " + m[1] + ")";
        return Locale.LS(msg || "Network error. Check connection and retry.");
    }

    setStatus(msg: string): void {
        this.statusLabel.textContent = Locale.LS("Status: ") + msg;
    }

    async loadImageFile(file: File): Promise<void> {
        if (file.size > MAX_FILE_SIZE) {
            this.setStatus(Locale.LS("Image too large (max 10MB)"));
            return;
        }
        if (!file.type.startsWith("image/")) {
            this.setStatus(Locale.LS("Please select an image file."));
            return;
        }
        try {
            const dataUrl = await ImportFromSchematicDialog.compressImage(file);
            this.imageDataUrl = dataUrl;
            this.fileNameLabel.textContent = file.name;
            const img = document.createElement("img");
            img.src = dataUrl;
            img.style.cssText = "max-width:100%;max-height:100%;";
            this.imagePreview.innerHTML = "";
            this.imagePreview.appendChild(img);
            this.analyzeButton.disabled = false;
            this.setStatus(Locale.LS("Image loaded. Click Analyze."));
        } catch (e) {
            this.setStatus(Locale.LS("Could not read image file."));
        }
    }

    // Read the image and downscale it (max 2048px on the long side, JPEG)
    // so oversized photos stay small enough to send to the API.
    static compressImage(file: File): Promise<string> {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const img = new Image();
                img.onload = () => {
                    const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(img.width, img.height));
                    if (scale >= 1 && file.type === "image/jpeg") {
                        resolve(reader.result as string);
                        return;
                    }
                    const canvas = document.createElement("canvas");
                    canvas.width = Math.max(1, Math.round(img.width * scale));
                    canvas.height = Math.max(1, Math.round(img.height * scale));
                    const ctx = canvas.getContext("2d");
                    if (!ctx) {
                        reject(new Error("no canvas"));
                        return;
                    }
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                    resolve(canvas.toDataURL("image/jpeg", JPEG_QUALITY));
                };
                img.onerror = () => reject(new Error("bad image"));
                img.src = reader.result as string;
            };
            reader.onerror = () => reject(new Error("read error"));
            reader.readAsDataURL(file);
        });
    }

    async onAnalyze(): Promise<void> {
        let apiKey = getApiKey();
        if (!apiKey) {
            const entered = window.prompt(Locale.LS("Enter your DeepSeek API key:"), "");
            if (entered == null || entered.trim() === "") {
                this.setStatus(Locale.LS("API key required."));
                return;
            }
            apiKey = entered.trim();
            setApiKey(apiKey);
            this.updateApiKeyLabel();
        }
        if (!this.imageDataUrl) {
            this.setStatus(Locale.LS("Please select an image first."));
            return;
        }
        this.analyzeButton.disabled = true;
        this.analyzeButton.textContent = Locale.LS("Analyzing...");
        this.setStatus(Locale.LS("Analyzing schematic..."));
        this.circuitTextArea.value = "";
        this.importButton.disabled = true;
        try {
            const text = await callDeepSeekApi(this.imageDataUrl, apiKey);
            this.circuitTextArea.value = text;
            this.analyzeButton.disabled = false;
            this.analyzeButton.textContent = Locale.LS("Analyze");
            this.importButton.disabled = false;
            this.setStatus(Locale.LS("Analysis complete. Review and click Import Circuit."));
        } catch (err: any) {
            this.analyzeButton.disabled = false;
            this.analyzeButton.textContent = Locale.LS("Analyze");
            this.setStatus(this.localizeError(err));
        }
    }

    onImport(): void {
        const text = this.circuitTextArea.value;
        if (!text) {
            this.setStatus(Locale.LS("No circuit text to import."));
            return;
        }
        this.sim.undoManager?.pushUndo();
        this.closeDialog();
        this.sim.importCircuitFromText(text, false);
    }

    closeDialog(): void {
        this.fileInput.remove();
        super.closeDialog();
    }
}

(window as any).ImportFromSchematicDialog = ImportFromSchematicDialog;
