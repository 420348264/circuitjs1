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

// "Import from Schematic Image" (pfalstad/circuitjs1 PR #300), with the
// original Gemini call replaced by DeepSeek.
//
// This module holds the API call and the pure helpers. It has no UI
// dependencies, so it can be unit-tested without loading CirSim/Dialog
// (which have circular imports). ImportFromSchematicDialog.ts is the
// thin dialog wrapper around it.
//
// The image is sent directly from the browser to the DeepSeek API
// (OpenAI-compatible chat completions endpoint, model deepseek-flash).
// No server is involved. The API key is stored in localStorage only,
// never in code, files or logs.

export const DEEPSEEK_API_URL = "https://api.deepseek.com/chat/completions";
export const DEEPSEEK_API_MODEL = "deepseek-flash";
export const DEEPSEEK_API_KEY_STORAGE_KEY = "deepseekApiKey";
export const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB, same limit as PR #300
export const MAX_IMAGE_DIMENSION = 2048; // downscale larger images before upload
export const JPEG_QUALITY = 0.85;

export const ANALYSIS_PROMPT =
    "You are a circuit analysis expert. Analyze the schematic image and output ONLY CircuitJS1/Falstad simulator text format. " +
    "Output nothing else — no explanation, no markdown, no comments.\n\n" +
    "FORMAT RULES:\n" +
    "- First line MUST be the header: $ 1 0.000005 10.20027730826997 50 5 43 5e-11\n" +
    "- Each subsequent line is one component or wire\n" +
    "- Component format: [type] [x1] [y1] [x2] [y2] [flags] [params...]\n" +
    "- All coordinates must be multiples of 16 (snap to grid)\n" +
    "- Typical component length is 96 pixels (6 grid units)\n" +
    "- Wires connect component endpoints\n\n" +
    "COMPONENT TYPE CODES:\n" +
    "- w = wire\n" +
    "- r = resistor: r x1 y1 x2 y2 0 [resistance]\n" +
    "- c = capacitor: c x1 y1 x2 y2 0 [capacitance] [initial_voltage]\n" +
    "- l = inductor: l x1 y1 x2 y2 0 [inductance] [initial_current]\n" +
    "- v = voltage source: v x1 y1 x2 y2 0 0 [max_voltage] [frequency] [dc_offset] [duty_cycle]\n" +
    "  (for DC: v x1 y1 x2 y2 0 0 [voltage] 0 0 0)\n" +
    "- i = current source: i x1 y1 x2 y2 0 [current]\n" +
    "- d = diode: d x1 y1 x2 y2 2 default\n" +
    "- z = zener diode: z x1 y1 x2 y2 2 default\n" +
    "- 162 = LED: 162 x1 y1 x2 y2 2 default 1 0 0 [color_index]\n" +
    "- t = BJT NPN: t x1 y1 x2 y2 0 1 [vbe] [vbc] [beta]\n" +
    "- t = BJT PNP: t x1 y1 x2 y2 1 -1 [vbe] [vbc] [beta]\n" +
    "- f = MOSFET N-ch: f x1 y1 x2 y2 0 [vt]\n" +
    "- f = MOSFET P-ch: f x1 y1 x2 y2 1 [vt]\n" +
    "- s = switch (SPST): s x1 y1 x2 y2 0 [open=1/closed=0]\n" +
    "- S = switch (SPDT): S x1 y1 x2 y2 0 [position]\n" +
    "- a = op-amp: a x1 y1 x2 y2 2 [gain] 0 0 0 0 [rail_voltage]\n" +
    "- g = ground: g x1 y1 x2 y2 0\n" +
    "- R = voltage rail: R x1 y1 x2 y2 0 0 [voltage] 0 0 0\n" +
    "- T = transformer: T x1 y1 x2 y2 0 [ratio] [coupling]\n" +
    "- I = inverter: I x1 y1 x2 y2 0\n" +
    "- 150 = AND gate: 150 x1 y1 x2 y2 0 [input_count]\n" +
    "- 151 = NAND gate: 151 x1 y1 x2 y2 0 [input_count]\n" +
    "- 152 = OR gate: 152 x1 y1 x2 y2 0 [input_count]\n" +
    "- 153 = NOR gate: 153 x1 y1 x2 y2 0 [input_count]\n" +
    "- 154 = XOR gate: 154 x1 y1 x2 y2 0 [input_count]\n\n" +
    "EXAMPLE 1 — Simple resistor divider (two resistors in series with voltage source):\n" +
    "$ 1 0.000005 10.20027730826997 50 5 43 5e-11\n" +
    "v 208 352 208 160 0 0 40 5 0 0 0.5\n" +
    "r 208 160 400 160 0 10000\n" +
    "r 400 160 400 352 0 10000\n" +
    "w 400 352 208 352 0\n\n" +
    "EXAMPLE 2 — RC low-pass filter:\n" +
    "$ 1 0.000005 10.20027730826997 50 5 43 5e-11\n" +
    "v 160 336 160 144 0 1 40 1000 0 0 0.5\n" +
    "r 160 144 352 144 0 1000\n" +
    "c 352 144 352 336 0 0.000001 0\n" +
    "w 352 336 160 336 0\n\n" +
    "EXAMPLE 3 — LED with current-limiting resistor:\n" +
    "$ 1 0.000005 10.20027730826997 50 5 43 5e-11\n" +
    "v 160 336 160 144 0 0 40 5 0 0 0.5\n" +
    "r 160 144 352 144 0 330\n" +
    "162 352 144 352 336 2 default 1 0 0 3\n" +
    "w 352 336 160 336 0\n\n" +
    "Now analyze the provided schematic image and output the CircuitJS1 text format:";

export function maskApiKey(key: string | null): string {
    if (key == null || key.length < 8)
        return "(not set)";
    return "****..." + key.substring(key.length - 4);
}

// Strip markdown code fences (```...```) from model output, if present.
export function stripCodeFences(text: string): string {
    return text.replace(/```[a-zA-Z]*\n?/g, "").replace(/```/g, "").trim();
}

// The model output must be CircuitJS1 text format: the first line is the
// "$ 1 ..." header. Returns an error message, or "" if the text looks ok.
export function validateCircuitText(text: string): string {
    if (!text || text.length < 10)
        return "Could not identify circuit components. Try a clearer image.";
    if (!text.startsWith("$ 1") && !text.startsWith("$ 3"))
        return "Could not identify circuit components. Try a clearer image.";
    return "";
}

export function getApiKey(): string {
    try {
        return window.localStorage.getItem(DEEPSEEK_API_KEY_STORAGE_KEY) || "";
    } catch (e) {
        return "";
    }
}

export function setApiKey(key: string): void {
    try {
        window.localStorage.setItem(DEEPSEEK_API_KEY_STORAGE_KEY, key);
    } catch (e) {
    }
}

// Send the schematic image (JPEG data URL) to DeepSeek and return the
// circuit text. Throws an Error with a user-facing message on failure.
// `fetchFn` is injectable so tests can stub the network call.
export async function callDeepSeekApi(
    imageDataUrl: string,
    apiKey: string,
    fetchFn: typeof fetch = fetch
): Promise<string> {
    const body = {
        model: DEEPSEEK_API_MODEL,
        messages: [{
            role: "user",
            content: [
                { type: "text", text: ANALYSIS_PROMPT },
                { type: "image_url", image_url: { url: imageDataUrl } }
            ]
        }],
        temperature: 0.1,
        max_tokens: 4096
    };
    let response: Response;
    try {
        response = await fetchFn(DEEPSEEK_API_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": "Bearer " + apiKey
            },
            body: JSON.stringify(body)
        });
    } catch (e) {
        throw new Error("Network error. Check connection and retry.");
    }
    if (response.status === 401 || response.status === 403)
        throw new Error("Invalid API key. Click Change to update.");
    if (response.status === 429)
        throw new Error("API rate limit reached. Wait a moment and retry.");
    if (!response.ok)
        throw new Error("API error (HTTP " + response.status + "). Try again.");
    let data: any;
    try {
        data = await response.json();
    } catch (e) {
        throw new Error("Could not identify circuit components. Try a clearer image.");
    }
    let text = "";
    try {
        text = data.choices[0].message.content;
    } catch (e) {
        throw new Error("Could not identify circuit components. Try a clearer image.");
    }
    text = stripCodeFences(String(text || ""));
    const err = validateCircuitText(text);
    if (err)
        throw new Error(err);
    return text;
}
