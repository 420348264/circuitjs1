import { describe, it, expect, vi } from "vitest";
import {
    ANALYSIS_PROMPT,
    callDeepSeekApi,
    maskApiKey,
    stripCodeFences,
    validateCircuitText
} from "./SchematicImageImport";

const GOOD_CIRCUIT =
    "$ 1 0.000005 10.20027730826997 50 5 43 5e-11\n" +
    "v 208 352 208 160 0 0 40 5 0 0 0.5\n" +
    "r 208 160 400 160 0 10000";

describe("SchematicImageImport helpers", () => {
    it("masks the API key, showing only the last 4 chars", () => {
        expect(maskApiKey("sk-abcdef1234567890")).toBe("****...7890");
        expect(maskApiKey("")).toBe("(not set)");
        expect(maskApiKey(null)).toBe("(not set)");
        expect(maskApiKey("short")).toBe("(not set)");
        // the full key must never appear in the masked form
        expect(maskApiKey("sk-abcdef1234567890")).not.toContain("sk-abcdef");
    });

    it("strips markdown code fences from model output", () => {
        expect(stripCodeFences("```\n" + GOOD_CIRCUIT + "\n```")).toBe(GOOD_CIRCUIT);
        expect(stripCodeFences(GOOD_CIRCUIT)).toBe(GOOD_CIRCUIT);
    });

    it("accepts valid circuit text, rejects anything else", () => {
        expect(validateCircuitText(GOOD_CIRCUIT)).toBe("");
        expect(validateCircuitText("")).not.toBe("");
        expect(validateCircuitText("hello world")).not.toBe("");
        expect(validateCircuitText("Here is your circuit:\n$ 1 0.000005 10.2 50 5 43 5e-11")).not.toBe("");
    });

    it("analysis prompt demands CircuitJS text format only", () => {
        expect(ANALYSIS_PROMPT).toContain("$ 1 0.000005 10.20027730826997 50 5 43 5e-11");
        expect(ANALYSIS_PROMPT).toContain("output ONLY CircuitJS1");
        expect(ANALYSIS_PROMPT).toContain("no markdown");
        expect(ANALYSIS_PROMPT).toContain("r = resistor");
        expect(ANALYSIS_PROMPT).toContain("162 = LED");
    });
});

describe("callDeepSeekApi (fetch stubbed, no real network)", () => {
    const imageDataUrl = "data:image/jpeg;base64,/9j/4AAQ==";

    it("posts an OpenAI-compatible request to the DeepSeek endpoint and returns cleaned circuit text", async () => {
        const fetchFn = vi.fn(async () => new Response(JSON.stringify({
            choices: [{ message: { content: "```\n" + GOOD_CIRCUIT + "\n```" } }]
        }), { status: 200 }));
        const text = await callDeepSeekApi(imageDataUrl, "sk-test-key", fetchFn as any);
        expect(text).toBe(GOOD_CIRCUIT);
        expect(fetchFn).toHaveBeenCalledTimes(1);
        const [url, init] = fetchFn.mock.calls[0] as unknown as [string, any];
        expect(url).toBe("https://api.deepseek.com/chat/completions");
        expect(init.method).toBe("POST");
        expect(init.headers["Authorization"]).toBe("Bearer sk-test-key");
        const body = JSON.parse(init.body);
        expect(body.model).toBe("deepseek-flash");
        expect(body.messages[0].content[1]).toEqual({
            type: "image_url",
            image_url: { url: imageDataUrl }
        });
        expect(body.messages[0].content[0].text).toContain("output ONLY CircuitJS1");
    });

    it("maps 401 to an invalid-key error", async () => {
        const fetchFn = vi.fn(async () => new Response("{}", { status: 401 }));
        await expect(callDeepSeekApi(imageDataUrl, "bad-key", fetchFn as any))
            .rejects.toThrow("Invalid API key");
    });

    it("maps 429 to a rate-limit error", async () => {
        const fetchFn = vi.fn(async () => new Response("{}", { status: 429 }));
        await expect(callDeepSeekApi(imageDataUrl, "sk-test-key", fetchFn as any))
            .rejects.toThrow("rate limit");
    });

    it("rejects model output that is not circuit text", async () => {
        const fetchFn = vi.fn(async () => new Response(JSON.stringify({
            choices: [{ message: { content: "I cannot see any circuit here." } }]
        }), { status: 200 }));
        await expect(callDeepSeekApi(imageDataUrl, "sk-test-key", fetchFn as any))
            .rejects.toThrow("Could not identify circuit components");
    });

    it("maps a network failure to a network error", async () => {
        const fetchFn = vi.fn(async () => { throw new Error("fetch failed"); });
        await expect(callDeepSeekApi(imageDataUrl, "sk-test-key", fetchFn as any))
            .rejects.toThrow("Network error");
    });
});
